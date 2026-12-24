package com.ldleread.app;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 完整词典 ECDICT 的本地存储：下载包校验、安全解压、按首字母分片查询、删除。
 *
 * <p>刻意不依赖 org.json / Android API，只吃一个目录参数，方便在桌面上用 javac
 * 跑解压与查询用例；Android 侧由 MainActivity 传入
 * {@code getExternalFilesDir(null)/dict} 与 {@code getCacheDir()}。</p>
 *
 * <p>难度永远用内置 DICT：本类只提供释义与音标，不参与 tagsOf/rankOf。</p>
 */
public final class DictStore {

    // 分片名:小写字母/下划线,长度由具体词典决定(标准包 2 位,大词库 3 位)。
    private static final String SHARD_RE = "^[a-z_]{2,3}\\.json\\.gz$";
    private static final int SHARD_CACHE = 2;

    private final File dir;        // 安装目录
    private final File cacheDir;   // zip 先落这里
    private final int shardLen;    // 2=标准 ECDICT,3=大词库
    private final String zipName;
    private final LinkedHashMap<String, Map<String, Object>> shardCache =
            new LinkedHashMap<String, Map<String, Object>>(4, 0.75f, true) {
                @Override protected boolean removeEldestEntry(Map.Entry<String, Map<String, Object>> e) {
                    return size() > SHARD_CACHE;
                }
            };

    public DictStore(File installDir, File cacheDir) {
        this(installDir, cacheDir, 2, "ecdict-shards.zip");
    }

    public DictStore(File installDir, File cacheDir, int shardLen, String zipName) {
        this.dir = installDir;
        this.cacheDir = cacheDir;
        this.shardLen = shardLen == 3 ? 3 : 2;
        this.zipName = zipName == null || zipName.length() == 0
                ? "ecdict-shards.zip" : zipName;
    }

    public File zipFile() {
        return new File(cacheDir, zipName);
    }

    public synchronized boolean installed() {
        return dir.isDirectory()
                && new File(dir, "manifest.json").isFile()
                && new File(dir, ".done").isFile();
    }

    /** 给页面用的安装状态 JSON。 */
    public synchronized String status() {
        if (!installed()) return "{\"installed\":false}";
        String version = "";
        long entries = 0L;
        try {
            Map<String, Object> m = readManifest(new File(dir, "manifest.json"));
            version = str(m.get("version"));
            entries = asLong(m.get("entries"));
        } catch (Exception ignored) { }
        return "{\"installed\":true,\"version\":" + q(version) + ",\"entries\":" + entries + "}";
    }

    /** 查词。找不到或未安装都返回 {"ok":false}，绝不抛异常给页面。 */
    public synchronized String lookup(String word) {
        try {
            if (!installed()) return "{\"ok\":false}";
            String w = word == null ? "" : word.trim().toLowerCase(Locale.US);
            if (w.isEmpty()) return "{\"ok\":false}";
            Map<String, Object> shard = shard(shardKey(w));
            Object v = shard == null ? null : shard.get(w);
            if (!(v instanceof List)) return "{\"ok\":false}";
            List<?> arr = (List<?>) v;
            String phon = arr.size() > 0 ? str(arr.get(0)) : "";
            String trans = arr.size() > 1 ? str(arr.get(1)) : "";
            if (phon.isEmpty() && trans.isEmpty()) return "{\"ok\":false}";
            return "{\"ok\":true,\"phon\":" + q(phon) + ",\"trans\":" + q(trans) + "}";
        } catch (Throwable t) {
            return "{\"ok\":false}";
        }
    }

    /**
     * 校验 + 解压安装。返回 "ok" / "badhash" / "fail:原因"。
     * 失败时删掉下下来的 zip，避免半成品留在 cache 里。
     */
    public synchronized String install(File zip, String expectedSha) {
        if (zip == null || !zip.isFile()) return "fail:下载文件不见了";
        String want = normalizeSha(expectedSha);
        if (!want.isEmpty()) {
            String got;
            try {
                got = sha256(zip);
            } catch (Exception e) {
                zip.delete();
                return "fail:校验失败";
            }
            if (!got.equalsIgnoreCase(want)) {
                zip.delete();
                return "badhash";
            }
        }
        File tmp = new File(parentOf(dir), dir.getName() + ".tmp");
        deleteTree(tmp);
        if (!tmp.mkdirs()) {
            zip.delete();
            return "fail:无法创建安装目录";
        }
        try {
            unzipSafe(zip, tmp);
        } catch (Exception e) {
            deleteTree(tmp);
            zip.delete();
            return "fail:" + msg(e);
        }
        File manifestFile = new File(tmp, "manifest.json");
        if (!manifestFile.isFile()) {
            deleteTree(tmp);
            zip.delete();
            return "fail:安装包缺少 manifest";
        }
        String version;
        long entries;
        try {
            Map<String, Object> m = readManifest(manifestFile);
            version = str(m.get("version"));
            entries = asLong(m.get("entries"));
        } catch (Exception e) {
            deleteTree(tmp);
            zip.delete();
            return "fail:manifest 解析失败";
        }
        try {
            writeText(new File(tmp, ".done"), version + "\n" + entries + "\n");
        } catch (Exception e) {
            deleteTree(tmp);
            zip.delete();
            return "fail:" + msg(e);
        }
        // 旧目录整块换掉：先删再改名；跨设备改名失败就退回复制。
        deleteTree(dir);
        if (!tmp.renameTo(dir)) {
            if (!dir.mkdirs()) {
                deleteTree(tmp);
                zip.delete();
                return "fail:无法写入安装目录";
            }
            try {
                copyTree(tmp, dir);
            } catch (Exception e) {
                deleteTree(dir);
                deleteTree(tmp);
                zip.delete();
                return "fail:" + msg(e);
            }
            deleteTree(tmp);
        }
        shardCache.clear();
        zip.delete();
        return "ok";
    }

    /** 删除已安装词典并清空分片缓存。 */
    public synchronized void delete() {
        shardCache.clear();
        deleteTree(dir);
        deleteTree(new File(parentOf(dir), dir.getName() + ".tmp"));
        File zip = zipFile();
        if (zip.isFile()) zip.delete();
    }

    /* ---------------- 分片 ---------------- */

    @SuppressWarnings("unchecked")
    private Map<String, Object> shard(String key) throws Exception {
        Map<String, Object> hit = shardCache.get(key);
        if (hit != null) return hit;
        File f = new File(dir, key + ".json.gz");
        if (!f.isFile()) return null;
        InputStream in = new GZIPInputStream(new BufferedInputStream(new FileInputStream(f)));
        String text;
        try {
            text = readAll(in);
        } finally {
            in.close();
        }
        Object root = new Json(text).parse();
        if (!(root instanceof Map)) return null;
        Map<String, Object> map = (Map<String, Object>) root;
        shardCache.put(key, map);
        return map;
    }

    // 取词的前 shardLen 个字符做分片键;非字母位补 '_'(a → a_, 123abc → __)。
    private String shardKey(String w) {
        StringBuilder sb = new StringBuilder(shardLen);
        for (int i = 0; i < shardLen; i++) {
            char c = w.length() > i ? w.charAt(i) : '_';
            sb.append(c >= 'a' && c <= 'z' ? c : '_');
        }
        return sb.toString();
    }

    // 只接受 manifest.json 或 [a-z_].json.gz；带路径分隔符/上跳的名字直接跳过。
    private static boolean safeEntry(String name) {
        if (name == null || name.isEmpty()) return false;
        if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0) return false;
        if (name.indexOf("..") >= 0) return false;
        if ("manifest.json".equals(name)) return true;
        return name.matches(SHARD_RE);
    }

    private static void unzipSafe(File zip, File outDir) throws Exception {
        ZipInputStream zipIn = new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)));
        byte[] buffer = new byte[65536];
        try {
            ZipEntry entry;
            while ((entry = zipIn.getNextEntry()) != null) {
                String name = entry.getName();
                if (entry.isDirectory() || !safeEntry(name)) {
                    zipIn.closeEntry();
                    continue;
                }
                File target = new File(outDir, name);
                // 再过一道 canonical 检查，双保险。
                String base = outDir.getCanonicalPath() + File.separator;
                if (!target.getCanonicalPath().startsWith(base)) {
                    zipIn.closeEntry();
                    continue;
                }
                FileOutputStream fos = new FileOutputStream(target);
                try {
                    int read;
                    while ((read = zipIn.read(buffer)) != -1) fos.write(buffer, 0, read);
                } finally {
                    fos.close();
                }
                zipIn.closeEntry();
            }
        } finally {
            zipIn.close();
        }
    }

    /* ---------------- 文件 / 文本工具 ---------------- */

    private static File parentOf(File f) {
        File p = f.getParentFile();
        return p == null ? new File(".") : p;
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteTree(k);
        }
        f.delete();
    }

    private static void copyTree(File from, File to) throws Exception {
        if (!to.exists() && !to.mkdirs()) throw new IOException("mkdir " + to.getName());
        File[] kids = from.listFiles();
        if (kids == null) return;
        byte[] buffer = new byte[65536];
        for (File k : kids) {
            File dst = new File(to, k.getName());
            if (k.isDirectory()) {
                copyTree(k, dst);
            } else {
                FileInputStream in = new FileInputStream(k);
                try {
                    FileOutputStream out = new FileOutputStream(dst);
                    try {
                        int read;
                        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                    } finally {
                        out.close();
                    }
                } finally {
                    in.close();
                }
            }
        }
    }

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        int read;
        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
        byte[] bytes = out.toByteArray();
        return new String(bytes, "UTF-8");
    }

    private static String readText(File f) throws Exception {
        FileInputStream in = new FileInputStream(f);
        try { return readAll(in); } finally { in.close(); }
    }

    private static void writeText(File f, String text) throws Exception {
        FileOutputStream out = new FileOutputStream(f);
        try { out.write(text.getBytes("UTF-8")); } finally { out.close(); }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> readManifest(File f) throws Exception {
        Object root = new Json(readText(f)).parse();
        if (!(root instanceof Map)) throw new IOException("manifest");
        return (Map<String, Object>) root;
    }

    private static long asLong(Object o) {
        if (o instanceof Number) return ((Number) o).longValue();
        try { return Long.parseLong(str(o)); } catch (Exception e) { return 0L; }
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static String msg(Exception e) {
        String m = e.getMessage();
        return (m == null || m.isEmpty()) ? e.getClass().getSimpleName() : m;
    }

    private static String normalizeSha(String raw) {
        String value = raw == null ? "" : raw.trim().toLowerCase(Locale.US);
        if (value.startsWith("sha256:")) value = value.substring(7);
        if (value.length() != 64) return "";
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return "";
        }
        return value;
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        FileInputStream input = new FileInputStream(file);
        try {
            byte[] buffer = new byte[16384];
            int read;
            while ((read = input.read(buffer)) != -1) digest.update(buffer, 0, read);
        } finally {
            input.close();
        }
        byte[] out = digest.digest();
        StringBuilder builder = new StringBuilder(out.length * 2);
        for (byte b : out) {
            builder.append(Character.forDigit((b >> 4) & 0xf, 16));
            builder.append(Character.forDigit(b & 0xf, 16));
        }
        return builder.toString();
    }

    private static String q(String s) {
        if (s == null) return "\"\"";
        StringBuilder b = new StringBuilder(s.length() + 2);
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
        return b.toString();
    }

    /* ---------------- 极简 JSON 解析（只服务本类的固定格式） ---------------- */

    private static final class Json {
        private final String s;
        private int i;

        Json(String s) { this.s = s == null ? "" : s; }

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
            if (c == 't') { expect("true"); return Boolean.TRUE; }
            if (c == 'f') { expect("false"); return Boolean.FALSE; }
            if (c == 'n') { expect("null"); return null; }
            return number();
        }

        private void expect(String word) {
            if (!s.startsWith(word, i)) throw new IllegalStateException("json token");
            i += word.length();
        }

        private Map<String, Object> object() {
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            i++; // {
            skip();
            if (i < s.length() && s.charAt(i) == '}') { i++; return m; }
            while (true) {
                skip();
                String k = string();
                skip();
                if (i >= s.length() || s.charAt(i) != ':') throw new IllegalStateException("json :");
                i++;
                Object v = value();
                m.put(k, v);
                skip();
                if (i >= s.length()) throw new IllegalStateException("json }");
                char c = s.charAt(i++);
                if (c == '}') return m;
                if (c != ',') throw new IllegalStateException("json ,");
            }
        }

        private List<Object> array() {
            List<Object> list = new ArrayList<Object>();
            i++; // [
            skip();
            if (i < s.length() && s.charAt(i) == ']') { i++; return list; }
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
                        case '"': b.append('"'); break;
                        case '\\': b.append('\\'); break;
                        case '/': b.append('/'); break;
                        case 'b': b.append('\b'); break;
                        case 'f': b.append('\f'); break;
                        case 'n': b.append('\n'); break;
                        case 'r': b.append('\r'); break;
                        case 't': b.append('\t'); break;
                        case 'u':
                            if (i + 4 <= s.length()) {
                                b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                                i += 4;
                            }
                            break;
                        default: b.append(e);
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
