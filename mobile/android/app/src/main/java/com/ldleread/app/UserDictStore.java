package com.ldleread.app;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/**
 * 用户词典的导入、列表、启用、删除与查词。纯 java.io/java.util，不引用 Android API。
 *
 * <p>目录：{@code <root>/<id>/} 每本一个，{@code <root>/index.json} 存清单。
 * 已导入的词典可以同时打开、按 id 分别查词；active 仅保留给旧接口。</p>
 *
 * <p>导入失败的错误码：toolarge / badzip / nofiles / unsupported / encrypted / openfail。</p>
 */
public final class UserDictStore {

    private static final long MAX_IMPORT_BYTES = 300L * 1024 * 1024;
    private static final int MAX_ZIP_ENTRIES = 2000;
    private static final int MAX_INDEX_BYTES = 4 * 1024 * 1024;
    private static final int MAX_NAME_CHARS = 120;
    private static final String INDEX = "index.json";

    private static final class Info {
        String id;
        String name;
        String format;
        long entries;

        Info(String id, String name, String format, long entries) {
            this.id = id;
            this.name = name;
            this.format = format;
            this.entries = entries;
        }
    }

    private static final class ImportError extends Exception {
        final String code;

        ImportError(String code, String message) {
            super(message);
            this.code = code;
        }
    }

    private final File root;
    private final Object importLock = new Object();
    private final List<Info> dicts = new ArrayList<Info>();
    private String activeId = "";
    private final Map<String, UserDict> openMap = new LinkedHashMap<String, UserDict>();
    private final Map<String, Long> openAttempt = new LinkedHashMap<String, Long>();
    private final java.util.Set<String> openFailed = new java.util.HashSet<String>();
    private final java.util.Set<String> opening = new java.util.HashSet<String>();
    private int gen;
    private int seq;

    public UserDictStore(File root) {
        File base = root == null ? new File("userdict") : root;
        if (!base.exists()) base.mkdirs();
        this.root = base;
        loadIndex();
        pruneMissing();
        writeIndexQuiet();
        if (activeId.length() > 0) requestOpenLocked(activeId);
    }

    // ------------------------------------------------------------ public API

    /** 导入一个 .mdx 或 StarDict 三件套 zip。成功后不自动启用。 */
    public String importFile(File src, String displayName) {
        synchronized (importLock) {
            return importInternal(src, displayName);
        }
    }

    /** 给页面用的清单 JSON。顺手清掉目录已不存在的条目，并把所有词典排进后台打开队列。 */
    public synchronized String listJson() {
        if (pruneMissing()) writeIndexQuiet();
        for (int i = 0; i < dicts.size(); i++) requestOpenLocked(dicts.get(i).id);
        StringBuilder out = new StringBuilder();
        out.append("{\"ok\":true,\"active\":").append(q(activeId)).append(",\"dicts\":[");
        for (int i = 0; i < dicts.size(); i++) {
            Info info = dicts.get(i);
            if (i > 0) out.append(',');
            out.append("{\"id\":").append(q(info.id));
            out.append(",\"name\":").append(q(info.name));
            out.append(",\"format\":").append(q(info.format));
            out.append(",\"entries\":").append(info.entries);
            out.append('}');
        }
        out.append("]}");
        return out.toString();
    }

    /** 启用一本（旧接口）；空串停用。不再关闭其它已打开的词典。 */
    public synchronized String setActive(String id) {
        String want = id == null ? "" : id.trim();
        if (want.length() == 0) {
            activeId = "";
            try {
                writeIndex();
            } catch (Exception e) {
                return activeFail("openfail");
            }
            return "{\"ok\":true,\"active\":\"\"}";
        }
        Info info = find(want);
        if (info == null || !new File(root, info.id).isDirectory()) {
            return activeFail("notfound");
        }
        if (!openMap.containsKey(want)) {
            UserDict fresh;
            try {
                fresh = openInfo(info);
            } catch (Exception e) {
                requestOpenLocked(want);
                return activeFail("openfail");
            }
            UserDict old = openMap.put(want, fresh);
            if (old != null && old != fresh) closeDict(old);
            openFailed.remove(want);
        }
        String oldActive = activeId;
        activeId = want;
        try {
            writeIndex();
        } catch (Exception e) {
            activeId = oldActive;
            return activeFail("openfail");
        }
        return "{\"ok\":true,\"active\":" + q(activeId) + "}";
    }

    /** 删除一本；只关闭并移除该 id，其它词典继续可用。 */
    public synchronized String delete(String id) {
        String want = id == null ? "" : id.trim();
        Info info = find(want);
        if (info == null) return activeFail("notfound");
        UserDict old = openMap.remove(want);
        openAttempt.remove(want);
        openFailed.remove(want);
        opening.remove(want);
        dicts.remove(info);
        if (want.equals(activeId)) activeId = "";
        try {
            writeIndex();
        } catch (Exception e) {
            return activeFail("openfail");
        }
        if (old != null) closeDict(old);
        rmrf(new File(root, info.id));
        return "{\"ok\":true,\"active\":" + q(activeId) + "}";
    }

    /** 查词（旧接口）：只查 active。 */
    public String lookup(String word) {
        String id;
        synchronized (this) {
            id = activeId;
        }
        if (id == null || id.length() == 0) return "{\"ok\":false}";
        return lookupIn(id, word);
    }

    /** 指定词典查词。未打开且未失败时返回 loading，并触发这本的后台打开。 */
    public String lookupIn(String id, String word) {
        if (id == null || word == null) return "{\"ok\":false}";
        String want = id.trim();
        UserDict dict;
        String name;
        boolean loading = false;
        synchronized (this) {
            Info info = find(want);
            if (info == null) return "{\"ok\":false}";
            dict = openMap.get(want);
            name = info.name;
            if (dict == null && !openFailed.contains(want)) {
                requestOpenLocked(want);
                loading = true;
            }
        }
        if (dict == null) {
            return loading ? "{\"ok\":false,\"loading\":true}" : "{\"ok\":false}";
        }
        try {
            String text;
            synchronized (dict) {
                text = dict.lookup(word);
            }
            if (text == null) return "{\"ok\":false}";
            return "{\"ok\":true,\"trans\":" + q(text)
                    + ",\"phon\":\"\",\"name\":" + q(name) + "}";
        } catch (Throwable t) {
            return "{\"ok\":false}";
        }
    }

    /** 关闭所有已打开实例；可重复调用。 */
    public synchronized void close() {
        gen++;
        List<UserDict> all = new ArrayList<UserDict>(openMap.values());
        openMap.clear();
        openAttempt.clear();
        openFailed.clear();
        opening.clear();
        for (int i = 0; i < all.size(); i++) closeDict(all.get(i));
    }

    /** 当前 active 是否已打开（供调试/测试）。 */
    public synchronized boolean ready() {
        return activeId.length() > 0 && openMap.containsKey(activeId);
    }

    // --------------------------------------------------------------- import

    private String importInternal(File src, String displayName) {
        if (src == null || !src.isFile()) {
            return fail("openfail");
        }
        String lower = src.getName().toLowerCase(Locale.US);
        File dir = null;
        boolean success = false;
        try {
            if (src.length() > MAX_IMPORT_BYTES) throw new ImportError("toolarge", "文件过大");
            String id = newId();
            dir = new File(root, id);
            if (!dir.mkdirs()) throw new ImportError("openfail", "无法创建目录");

            String format;
            if (lower.endsWith(".mdx")) {
                format = "mdx";
                File target = new File(dir, "dict.mdx");
                copyCapped(src, target, MAX_IMPORT_BYTES);
            } else if (lower.endsWith(".zip")) {
                format = "stardict";
                unzip(src, dir);
                keepOneSet(dir);
            } else {
                throw new ImportError("unsupported", "只支持 .mdx 或 StarDict .zip");
            }

            String title;
            long entries;
            UserDict probe = openDir(dir, format);
            try {
                title = probe.title();
                entries = probe.entries();
            } finally {
                try {
                    probe.close();
                } catch (Throwable ignored) {
                }
            }
            String name = displayName == null ? "" : displayName.trim();
            int dot = name.lastIndexOf('.');
            if (dot > 0) name = name.substring(0, dot);
            if (title != null && title.trim().length() > 0) name = title.trim();
            if (name.length() == 0) name = id;
            if (name.length() > MAX_NAME_CHARS) name = name.substring(0, MAX_NAME_CHARS);

            synchronized (this) {
                dicts.add(new Info(id, name, format, entries));
                try {
                    writeIndex();
                } catch (Exception e) {
                    dicts.remove(dicts.size() - 1);
                    throw new ImportError("openfail", "写入索引失败");
                }
            }
            success = true;
            return "{\"ok\":true,\"id\":" + q(id) + ",\"name\":" + q(name)
                    + ",\"format\":" + q(format) + ",\"entries\":" + entries + "}";
        } catch (ImportError e) {
            return fail(e.code);
        } catch (Throwable t) {
            return fail("openfail");
        } finally {
            if (!success && dir != null) rmrf(dir);
        }
    }

    private UserDict openDir(File dir, String format) throws ImportError {
        try {
            if ("mdx".equals(format)) {
                MdxReader reader = new MdxReader();
                reader.open(new File(dir, "dict.mdx"));
                return reader;
            }
            File ifo = findIfo(dir);
            if (ifo == null) throw new ImportError("nofiles", "缺少 .ifo");
            StarDictReader reader = new StarDictReader();
            reader.open(ifo);
            return reader;
        } catch (ImportError e) {
            throw e;
        } catch (Throwable t) {
            String msg = t.getMessage() == null ? "" : t.getMessage().toLowerCase(Locale.US);
            if (msg.indexOf("encrypted") >= 0) {
                throw new ImportError("encrypted", "加密词典");
            }
            throw new ImportError("openfail", "无法打开词典");
        }
    }

    private UserDict openInfo(Info info) throws Exception {
        File dir = new File(root, info.id);
        if ("mdx".equals(info.format)) {
            MdxReader reader = new MdxReader();
            reader.open(new File(dir, "dict.mdx"));
            return reader;
        }
        File ifo = findIfo(dir);
        if (ifo == null) throw new IOException("缺少 .ifo");
        StarDictReader reader = new StarDictReader();
        reader.open(ifo);
        return reader;
    }

    private static File findIfo(File dir) {
        File[] list = dir.listFiles();
        if (list == null) return null;
        for (int i = 0; i < list.length; i++) {
            if (list[i].isFile()
                    && list[i].getName().toLowerCase(Locale.US).endsWith(".ifo")) {
                return list[i];
            }
        }
        return null;
    }

    // ------------------------------------------------------------------ zip

    private void unzip(File zip, File dest) throws ImportError {
        ZipInputStream in = null;
        long total = 0;
        int count = 0;
        try {
            in = new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)));
            byte[] buf = new byte[32768];
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                String raw = entry.getName();
                if (raw == null || raw.length() == 0) throw new ImportError("badzip", "空文件名");
                count++;
                if (count > MAX_ZIP_ENTRIES) throw new ImportError("toolarge", "条目过多");
                String name = checkEntryName(raw);
                if (entry.isDirectory() || raw.endsWith("/")) continue;
                String base = name.toLowerCase(Locale.US);
                if (!allowed(base)) continue;
                File target = new File(dest, base);
                if (target.exists()) throw new ImportError("badzip", "同名文件");
                OutputStream out = new FileOutputStream(target);
                try {
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        total += n;
                        if (total > MAX_IMPORT_BYTES) {
                            throw new ImportError("toolarge", "解压后过大");
                        }
                        out.write(buf, 0, n);
                    }
                } finally {
                    try {
                        out.close();
                    } catch (IOException ignored) {
                    }
                }
            }
        } catch (ImportError e) {
            throw e;
        } catch (ZipException e) {
            throw new ImportError("badzip", "zip 损坏");
        } catch (IOException e) {
            throw new ImportError("badzip", "zip 读取失败");
        } finally {
            if (in != null) {
                try {
                    in.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    /** 只允许根下或恰好一层目录；拒绝绝对路径、反斜杠、.. 等。 */
    private static String checkEntryName(String raw) throws ImportError {
        if (raw.indexOf('\\') >= 0 || raw.indexOf('\u0000') >= 0) {
            throw new ImportError("badzip", "非法路径");
        }
        if (raw.startsWith("/") || raw.matches("^[A-Za-z]:.*")) {
            throw new ImportError("badzip", "绝对路径");
        }
        String clean = raw;
        while (clean.endsWith("/")) clean = clean.substring(0, clean.length() - 1);
        String[] parts = clean.split("/", -1);
        if (parts.length == 0 || parts.length > 2) {
            throw new ImportError("badzip", "目录层数过多");
        }
        for (int i = 0; i < parts.length; i++) {
            String part = parts[i];
            if (part.length() == 0 || part.equals(".") || part.equals("..")
                    || part.indexOf(':') >= 0) {
                throw new ImportError("badzip", "非法路径");
            }
        }
        return parts[parts.length - 1];
    }

    private static boolean allowed(String name) {
        return name.endsWith(".ifo") || name.endsWith(".idx") || name.endsWith(".idx.gz")
                || name.endsWith(".dict") || name.endsWith(".dict.dz");
    }

    /** 找到一组同名 ifo/idx/dict(.dz)，删掉其余文件。 */
    private void keepOneSet(File dir) throws ImportError {
        File[] list = dir.listFiles();
        if (list == null || list.length == 0) throw new ImportError("nofiles", "没有词典文件");
        Arrays.sort(list);
        List<File> keep = null;
        for (int i = 0; i < list.length && keep == null; i++) {
            String name = list[i].getName();
            String lower = name.toLowerCase(Locale.US);
            if (!lower.endsWith(".ifo")) continue;
            String base = name.substring(0, name.length() - 4);
            File idx = pick(dir, base + ".idx", base + ".idx.gz");
            File dict = pick(dir, base + ".dict", base + ".dict.dz");
            if (idx != null && dict != null) {
                keep = new ArrayList<File>();
                keep.add(list[i]);
                keep.add(idx);
                keep.add(dict);
            }
        }
        if (keep == null) throw new ImportError("nofiles", "缺少同名的 ifo/idx/dict");
        for (int i = 0; i < list.length; i++) {
            if (!keep.contains(list[i])) rmrf(list[i]);
        }
        if (findIfo(dir) == null) throw new ImportError("nofiles", "缺少 .ifo");
    }

    private static File pick(File dir, String a, String b) {
        File f = new File(dir, a);
        if (f.isFile()) return f;
        f = new File(dir, b);
        return f.isFile() ? f : null;
    }

    // -------------------------------------------------------------- index io

    private void loadIndex() {
        File file = new File(root, INDEX);
        if (!file.isFile() || file.length() > MAX_INDEX_BYTES) return;
        try {
            Object parsed = new Json(readText(file)).parse();
            if (!(parsed instanceof Map)) return;
            Map<?, ?> map = (Map<?, ?>) parsed;
            Object active = map.get("active");
            activeId = active == null ? "" : String.valueOf(active);
            Object list = map.get("dicts");
            if (list instanceof List) {
                List<?> array = (List<?>) list;
                for (int i = 0; i < array.size(); i++) {
                    Object item = array.get(i);
                    if (!(item instanceof Map)) continue;
                    Map<?, ?> m = (Map<?, ?>) item;
                    String id = str(m.get("id"));
                    String name = str(m.get("name"));
                    String format = str(m.get("format"));
                    if (!safeId(id)) continue;
                    if (!"mdx".equals(format) && !"stardict".equals(format)) continue;
                    if (find(id) != null) continue;
                    dicts.add(new Info(id, name, format, asLong(m.get("entries"))));
                }
            }
            if (!safeId(activeId)) activeId = "";
        } catch (Throwable ignored) {
            dicts.clear();
            activeId = "";
        }
    }

    private boolean pruneMissing() {
        boolean changed = false;
        Iterator<Info> it = dicts.iterator();
        while (it.hasNext()) {
            Info info = it.next();
            if (!new File(root, info.id).isDirectory()) {
                it.remove();
                UserDict open = openMap.remove(info.id);
                openAttempt.remove(info.id);
                openFailed.remove(info.id);
                opening.remove(info.id);
                if (open != null) closeDict(open);
                if (info.id.equals(activeId)) activeId = "";
                changed = true;
            }
        }
        return changed;
    }

    private String indexJson() {
        StringBuilder out = new StringBuilder();
        out.append("{\"active\":").append(q(activeId)).append(",\"dicts\":[");
        for (int i = 0; i < dicts.size(); i++) {
            Info info = dicts.get(i);
            if (i > 0) out.append(',');
            out.append("{\"id\":").append(q(info.id));
            out.append(",\"name\":").append(q(info.name));
            out.append(",\"format\":").append(q(info.format));
            out.append(",\"entries\":").append(info.entries);
            out.append(",\"dir\":").append(q(info.id));
            out.append('}');
        }
        out.append("]}");
        return out.toString();
    }

    private void writeIndex() throws Exception {
        File tmp = new File(root, INDEX + ".tmp");
        File target = new File(root, INDEX);
        writeText(tmp, indexJson());
        if (target.exists() && !target.delete()) {
            throw new IOException("index busy");
        }
        if (!tmp.renameTo(target)) {
            tmp.delete();
            throw new IOException("index rename");
        }
    }

    private void writeIndexQuiet() {
        try {
            writeIndex();
        } catch (Exception ignored) {
        }
    }

    // ------------------------------------------------------------- internals

    private Info find(String id) {
        if (id == null) return null;
        for (int i = 0; i < dicts.size(); i++) {
            if (dicts.get(i).id.equals(id)) return dicts.get(i);
        }
        return null;
    }

    private String newId() {
        while (true) {
            String id = "u" + Long.toString(System.currentTimeMillis(), 36) + "-" + (seq++);
            if (safeId(id) && !new File(root, id).exists()) return id;
        }
    }

    private static boolean safeId(String id) {
        return id != null && id.matches("[A-Za-z0-9_-]{1,64}");
    }

    private synchronized void requestOpenLocked(final String id) {
        if (id == null || id.length() == 0) return;
        if (openMap.containsKey(id) || openFailed.contains(id) || opening.contains(id)) return;
        long now = System.currentTimeMillis();
        Long last = openAttempt.get(id);
        if (last != null && now - last.longValue() < 3000L) return;
        openAttempt.put(id, Long.valueOf(now));
        opening.add(id);
        final int g = gen;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                Info info;
                synchronized (UserDictStore.this) {
                    info = find(id);
                    if (info == null || g != gen) {
                        opening.remove(id);
                        return;
                    }
                }
                UserDict fresh = null;
                try {
                    fresh = openInfo(info);
                } catch (Throwable ignored) {
                }
                boolean inserted = false;
                synchronized (UserDictStore.this) {
                    opening.remove(id);
                    if (g != gen) {
                        // store 已 close：丢弃这次结果
                    } else if (fresh != null) {
                        if (find(id) != null && !openMap.containsKey(id)) {
                            openMap.put(id, fresh);
                            openFailed.remove(id);
                            inserted = true;
                        }
                    } else if (find(id) != null) {
                        openFailed.add(id);
                        if (id.equals(activeId)) {
                            // 旧接口的预打开失败：清掉 active，列表里立刻能看到未启用。
                            activeId = "";
                            writeIndexQuiet();
                        }
                    }
                }
                if (fresh != null && !inserted) closeDict(fresh);
            }
        }, "userdict-open-" + id);
        t.setDaemon(true);
        t.start();
    }

    private static void closeDict(UserDict dict) {
        if (dict == null) return;
        try {
            synchronized (dict) {
                dict.close();
            }
        } catch (Throwable ignored) {
        }
    }

    private String activeFail(String code) {
        return "{\"ok\":false,\"error\":\"" + code + "\",\"active\":" + q(activeId) + "}";
    }

    private static String fail(String code) {
        return "{\"ok\":false,\"error\":\"" + code + "\"}";
    }

    private static void copyCapped(File src, File target, long cap) throws ImportError {
        InputStream in = null;
        OutputStream out = null;
        long total = 0;
        try {
            in = new BufferedInputStream(new FileInputStream(src));
            out = new FileOutputStream(target);
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > cap) throw new ImportError("toolarge", "文件过大");
                out.write(buf, 0, n);
            }
        } catch (ImportError e) {
            throw e;
        } catch (IOException e) {
            throw new ImportError("openfail", "复制失败");
        } finally {
            if (in != null) {
                try {
                    in.close();
                } catch (IOException ignored) {
                }
            }
            if (out != null) {
                try {
                    out.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    private static void rmrf(File f) {
        if (f == null) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (int i = 0; i < children.length; i++) rmrf(children[i]);
            }
        }
        f.delete();
    }

    private static String readText(File f) throws Exception {
        FileInputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return new String(out.toByteArray(), "UTF-8");
        } finally {
            in.close();
        }
    }

    private static void writeText(File f, String text) throws Exception {
        FileOutputStream out = new FileOutputStream(f);
        try {
            out.write(text.getBytes("UTF-8"));
        } finally {
            out.close();
        }
    }

    private static long asLong(Object o) {
        if (o instanceof Number) return ((Number) o).longValue();
        try {
            return Long.parseLong(String.valueOf(o));
        } catch (Exception e) {
            return 0L;
        }
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static String q(String s) {
        if (s == null) return "\"\"";
        StringBuilder b = new StringBuilder(s.length() + 2);
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':
                    b.append("\\\"");
                    break;
                case '\\':
                    b.append("\\\\");
                    break;
                case '\n':
                    b.append("\\n");
                    break;
                case '\r':
                    b.append("\\r");
                    break;
                case '\t':
                    b.append("\\t");
                    break;
                case '\u2028':
                    b.append("\\u2028");
                    break;
                case '\u2029':
                    b.append("\\u2029");
                    break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
        return b.toString();
    }

    /* ---------------- 极简 JSON 解析（只服务 index.json） ---------------- */

    private static final class Json {
        private final String s;
        private int i;

        Json(String s) {
            this.s = s == null ? "" : s;
        }

        Object parse() {
            Object v = value();
            skip();
            return v;
        }

        private void skip() {
            while (i < s.length()) {
                char c = s.charAt(i);
                if (c == ' ' || c == '\t' || c == '\n' || c == '\r') i++;
                else break;
            }
        }

        private Object value() {
            skip();
            if (i >= s.length()) throw new IllegalStateException("json eof");
            char c = s.charAt(i);
            if (c == '{') return object();
            if (c == '[') return array();
            if (c == '"') return string();
            if (c == 't') {
                expect("true");
                return Boolean.TRUE;
            }
            if (c == 'f') {
                expect("false");
                return Boolean.FALSE;
            }
            if (c == 'n') {
                expect("null");
                return null;
            }
            return number();
        }

        private void expect(String word) {
            if (!s.startsWith(word, i)) throw new IllegalStateException("json token");
            i += word.length();
        }

        private Map<String, Object> object() {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            i++;
            skip();
            if (i < s.length() && s.charAt(i) == '}') {
                i++;
                return m;
            }
            while (true) {
                skip();
                String k = string();
                skip();
                if (i >= s.length() || s.charAt(i) != ':') throw new IllegalStateException("json :");
                i++;
                m.put(k, value());
                skip();
                if (i >= s.length()) throw new IllegalStateException("json }");
                char c = s.charAt(i++);
                if (c == '}') return m;
                if (c != ',') throw new IllegalStateException("json ,");
            }
        }

        private List<Object> array() {
            List<Object> list = new ArrayList<Object>();
            i++;
            skip();
            if (i < s.length() && s.charAt(i) == ']') {
                i++;
                return list;
            }
            while (true) {
                list.add(value());
                skip();
                if (i >= s.length()) throw new IllegalStateException("json ]");
                char c = s.charAt(i++);
                if (c == ']') return list;
                if (c != ',') throw new IllegalStateException("json ,");
            }
        }

        private String string() {
            if (i >= s.length() || s.charAt(i) != '"') throw new IllegalStateException("json str");
            i++;
            StringBuilder b = new StringBuilder();
            while (i < s.length()) {
                char c = s.charAt(i++);
                if (c == '"') return b.toString();
                if (c == '\\') {
                    if (i >= s.length()) break;
                    char e = s.charAt(i++);
                    switch (e) {
                        case '"':
                            b.append('"');
                            break;
                        case '\\':
                            b.append('\\');
                            break;
                        case '/':
                            b.append('/');
                            break;
                        case 'b':
                            b.append('\b');
                            break;
                        case 'f':
                            b.append('\f');
                            break;
                        case 'n':
                            b.append('\n');
                            break;
                        case 'r':
                            b.append('\r');
                            break;
                        case 't':
                            b.append('\t');
                            break;
                        case 'u':
                            if (i + 4 <= s.length()) {
                                b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                                i += 4;
                            }
                            break;
                        default:
                            b.append(e);
                    }
                } else {
                    b.append(c);
                }
            }
            throw new IllegalStateException("json str eof");
        }

        private Double number() {
            int start = i;
            while (i < s.length()) {
                char c = s.charAt(i);
                if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.'
                        || c == 'e' || c == 'E') i++;
                else break;
            }
            if (start == i) throw new IllegalStateException("json num");
            return Double.valueOf(s.substring(start, i));
        }
    }
}
