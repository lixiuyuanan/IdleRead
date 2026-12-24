package com.ldleread.app;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.zip.DataFormatException;
import java.util.zip.GZIPInputStream;
import java.util.zip.Inflater;

/**
 * StarDict 只读解析器：.ifo / .idx(.gz) / .dict / .dict.dz。
 *
 * .dict.dz 为 dictzip（gzip FEXTRA "RA" 分块），按需只解压命中的块；
 * 没有 RA 扩展名的普通 .gz 允许整文件解压，但解压后超过 256MB 直接拒绝。
 */
public class StarDictReader implements UserDict {

    private static final int MAX_IFO_BYTES = 256 * 1024;
    private static final int MAX_IDX_BYTES = 64 * 1024 * 1024;
    private static final int MAX_RECORD_BYTES = 8 * 1024 * 1024;
    private static final int MAX_RECORD_CHARS = 4000;
    private static final long MAX_ENTRIES = 5000000L;
    private static final long MAX_DECOMPRESSED = 256L * 1024 * 1024;
    private static final int MAX_CHUNKS = 200000;
    private static final int MAX_CHUNK_COMPRESSED = 4 * 1024 * 1024;
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private static final class Entry {
        final String word;
        final long offset;
        final int size;

        Entry(String word, long offset, int size) {
            this.word = word;
            this.offset = offset;
            this.size = size;
        }
    }

    private final List<Entry> entries = new ArrayList<Entry>();
    private String[] words = new String[0];
    private int[] exactOrder;
    private int[] lowerOrder;
    private String[] lowerWords;
    private String dictTitle = "";
    private String typeSequence;
    private long declaredCount;
    private String basePath = "";
    private DictData data;

    @Override
    public void open(File f) throws Exception {
        close();
        try {
            if (f == null) throw new IOException("词典文件不存在：null");
            basePath = resolveBase(f);
            File ifo = new File(basePath + ".ifo");
            if (!ifo.isFile()) {
                throw new IOException("不是 StarDict 词典：缺少 " + ifo.getName());
            }
            readIfo(ifo);
            File idx = new File(basePath + ".idx");
            File idxGz = new File(basePath + ".idx.gz");
            if (idxGz.isFile()) {
                readIdx(readGzip(idxGz, MAX_IDX_BYTES));
            } else if (idx.isFile()) {
                readIdx(readFile(idx, MAX_IDX_BYTES));
            } else {
                throw new IOException("不是 StarDict 词典：缺少 .idx / .idx.gz");
            }
            data = DictData.open(basePath);
            for (int i = 0; i < entries.size(); i++) {
                Entry e = entries.get(i);
                if (e.offset < 0 || e.size < 0 || e.offset + e.size > data.length()) {
                    throw new IOException("StarDict .idx 与 .dict 不匹配（第 " + i
                            + " 条记录越界）");
                }
            }
            words = new String[entries.size()];
            for (int i = 0; i < entries.size(); i++) words[i] = entries.get(i).word;
            exactOrder = buildOrder(words);
            if (dictTitle.length() == 0) {
                dictTitle = new File(basePath).getName();
            }
        } catch (IOException e) {
            close();
            if (e.getMessage() == null || e.getMessage().length() == 0) {
                throw new IOException("StarDict 文件不完整：" + e.getClass().getSimpleName());
            }
            throw e;
        } catch (RuntimeException e) {
            close();
            throw new IOException("读取 StarDict 失败：" + describe(e));
        } catch (Exception e) {
            close();
            throw new IOException("读取 StarDict 失败：" + describe(e));
        }
    }

    @Override
    public String lookup(String word) {
        if (word == null || entries.isEmpty()) return null;
        try {
            List<Integer> hits = collect(exactOrder, words, word);
            if (hits.isEmpty()) {
                if (lowerOrder == null) buildLower();
                hits = collect(lowerOrder, lowerWords, word.toLowerCase(Locale.ROOT));
            }
            if (hits.isEmpty()) return null;
            LinkedHashSet<String> uniq = new LinkedHashSet<String>();
            for (int i = 0; i < hits.size(); i++) {
                String text = recordText(entries.get(hits.get(i).intValue()));
                if (text.length() > 0) uniq.add(text);
            }
            if (uniq.isEmpty()) return "";
            StringBuilder out = new StringBuilder();
            for (String s : uniq) {
                if (out.length() > 0) out.append('\n');
                out.append(s);
            }
            return out.toString();
        } catch (Throwable t) {
            return null;
        }
    }

    @Override
    public String title() {
        return dictTitle;
    }

    @Override
    public long entries() {
        return declaredCount > 0 ? declaredCount : entries.size();
    }

    @Override
    public List<String> headwords(int limit) {
        if (limit <= 0 || entries.isEmpty()) return Collections.emptyList();
        int n = Math.min(limit, entries.size());
        List<String> out = new ArrayList<String>(n);
        for (int i = 0; i < n; i++) out.add(entries.get(i).word);
        return out;
    }

    @Override
    public void close() {
        DictData d = data;
        data = null;
        if (d != null) d.close();
        entries.clear();
        words = new String[0];
        exactOrder = null;
        lowerOrder = null;
        lowerWords = null;
        dictTitle = "";
        typeSequence = null;
        declaredCount = 0;
    }

    // ------------------------------------------------------------------ ifo

    private void readIfo(File ifo) throws IOException {
        String text = new String(readFile(ifo, MAX_IFO_BYTES), UTF8);
        if (text.length() > 0 && text.charAt(0) == '\ufeff') text = text.substring(1);
        String[] lines = text.split("\r?\n");
        boolean any = false;
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            int eq = line.indexOf('=');
            if (eq <= 0) continue;
            String key = line.substring(0, eq).trim().toLowerCase(Locale.ROOT);
            String value = line.substring(eq + 1).trim();
            any = true;
            if (key.equals("bookname")) {
                dictTitle = value;
            } else if (key.equals("wordcount")) {
                try {
                    declaredCount = Long.parseLong(value);
                } catch (NumberFormatException ignored) {
                    declaredCount = 0;
                }
            } else if (key.equals("sametypesequence")) {
                typeSequence = value;
            }
        }
        if (!any) {
            throw new IOException("不是 StarDict 词典：.ifo 内容无效");
        }
        if (declaredCount < 0 || declaredCount > MAX_ENTRIES) {
            throw new IOException("StarDict wordcount 异常：" + declaredCount);
        }
    }

    // ------------------------------------------------------------------ idx

    private void readIdx(byte[] b) throws IOException {
        int p = 0;
        while (p < b.length) {
            int z = p;
            while (z < b.length && b[z] != 0) z++;
            if (z >= b.length) {
                throw new IOException("StarDict .idx 不完整：词条缺少终止符");
            }
            if (z + 9 > b.length) {
                throw new IOException("StarDict .idx 不完整：记录索引被截断");
            }
            String word = new String(b, p, z - p, UTF8);
            long off = readU32BE(b, z + 1);
            long size = readU32BE(b, z + 5);
            if (off < 0 || size < 0 || size > MAX_RECORD_BYTES) {
                throw new IOException("StarDict .idx 记录长度异常：" + word);
            }
            entries.add(new Entry(word, off, (int) size));
            if (entries.size() > MAX_ENTRIES) {
                throw new IOException("StarDict 词条数超出限制");
            }
            p = z + 9;
        }
        if (entries.isEmpty()) {
            throw new IOException("StarDict .idx 没有任何词条");
        }
    }

    // ----------------------------------------------------------------- dict

    private String recordText(Entry e) throws IOException {
        byte[] raw = data.read(e.offset, e.size);
        StringBuilder out = new StringBuilder();
        int p = 0;
        int n = raw.length;
        if (typeSequence != null && typeSequence.length() > 0) {
            for (int k = 0; k < typeSequence.length() && p < n; k++) {
                char type = typeSequence.charAt(k);
                if (isUpper(type)) {
                    if (p + 4 > n) break;
                    long sz = readU32BE(raw, p);
                    p += 4;
                    int len = (int) Math.min(sz, n - p);
                    appendField(out, type, raw, p, len);
                    p += len;
                } else {
                    int z = indexOfZero(raw, p);
                    if (z < 0) z = n;
                    appendField(out, type, raw, p, z - p);
                    p = z + 1;
                }
            }
        } else {
            while (p < n) {
                char type = (char) (raw[p] & 0xff);
                p++;
                if (isUpper(type)) {
                    if (p + 4 > n) break;
                    long sz = readU32BE(raw, p);
                    p += 4;
                    int len = (int) Math.min(sz, n - p);
                    appendField(out, type, raw, p, len);
                    p += len;
                } else {
                    int z = indexOfZero(raw, p);
                    if (z < 0) z = n;
                    appendField(out, type, raw, p, z - p);
                    p = z + 1;
                }
            }
        }
        String s = out.toString().trim();
        if (s.length() > MAX_RECORD_CHARS) s = s.substring(0, MAX_RECORD_CHARS);
        return s;
    }

    private static void appendField(StringBuilder out, char type, byte[] b, int off, int len) {
        if (!isTextType(type) || len <= 0) return;
        String s = new String(b, off, len, UTF8);
        if (type == 'h' || type == 'x' || type == 'g') {
            s = htmlToText(s);
        } else {
            s = stripNul(s).trim();
        }
        if (s.length() == 0) return;
        if (out.length() > 0) out.append('\n');
        out.append(s);
    }

    private static boolean isUpper(char c) {
        return c >= 'A' && c <= 'Z';
    }

    private static boolean isTextType(char c) {
        return c == 'm' || c == 'l' || c == 't' || c == 'x' || c == 'h'
                || c == 'g' || c == 'y' || c == 'k' || c == 'w' || c == 'r';
    }

    // --------------------------------------------------------------- search

    private List<Integer> collect(int[] order, String[] source, String key) {
        List<Integer> hits = new ArrayList<Integer>();
        int lo = 0;
        int hi = order.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (source[order[mid]].compareTo(key) < 0) {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        for (int i = lo; i < order.length; i++) {
            if (!source[order[i]].equals(key)) break;
            hits.add(Integer.valueOf(order[i]));
        }
        return hits;
    }

    private void buildLower() {
        lowerWords = new String[words.length];
        for (int i = 0; i < words.length; i++) {
            lowerWords[i] = words[i].toLowerCase(Locale.ROOT);
        }
        lowerOrder = buildOrder(lowerWords);
    }

    private static int[] buildOrder(final String[] source) {
        Integer[] box = new Integer[source.length];
        for (int i = 0; i < source.length; i++) box[i] = Integer.valueOf(i);
        Arrays.sort(box, new Comparator<Integer>() {
            @Override
            public int compare(Integer a, Integer b) {
                return source[a.intValue()].compareTo(source[b.intValue()]);
            }
        });
        int[] out = new int[box.length];
        for (int i = 0; i < box.length; i++) out[i] = box[i].intValue();
        return out;
    }

    // --------------------------------------------------------------- helpers

    private static String resolveBase(File f) {
        if (f.isDirectory()) {
            File[] list = f.listFiles();
            if (list != null) {
                for (int i = 0; i < list.length; i++) {
                    String name = list[i].getName().toLowerCase(Locale.ROOT);
                    if (name.endsWith(".ifo")) {
                        return new File(f, list[i].getName().substring(
                                0, list[i].getName().length() - 4)).getPath();
                    }
                }
            }
            return new File(f, f.getName()).getPath();
        }
        String path = f.getPath();
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".dict.dz")) return path.substring(0, path.length() - 8);
        if (lower.endsWith(".idx.gz")) return path.substring(0, path.length() - 7);
        if (lower.endsWith(".ifo")) return path.substring(0, path.length() - 4);
        if (lower.endsWith(".idx")) return path.substring(0, path.length() - 4);
        if (lower.endsWith(".dict")) return path.substring(0, path.length() - 5);
        return path;
    }

    private static byte[] readFile(File f, int cap) throws IOException {
        long len = f.length();
        if (len < 0 || len > cap) {
            throw new IOException("文件过大：" + f.getName() + "（上限 " + cap + " 字节）");
        }
        byte[] b = new byte[(int) len];
        FileInputStream in = new FileInputStream(f);
        try {
            int off = 0;
            while (off < b.length) {
                int n = in.read(b, off, b.length - off);
                if (n < 0) throw new EOFException("文件被截断：" + f.getName());
                off += n;
            }
        } finally {
            try {
                in.close();
            } catch (IOException ignored) {
            }
        }
        return b;
    }

    private static byte[] readGzip(File f, int cap) throws IOException {
        FileInputStream fin = new FileInputStream(f);
        GZIPInputStream in = new GZIPInputStream(fin);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        try {
            int n;
            while ((n = in.read(buf)) >= 0) {
                out.write(buf, 0, n);
                if (out.size() > cap) {
                    throw new IOException("gzip 解压后过大：" + f.getName());
                }
            }
        } finally {
            try {
                in.close();
            } catch (IOException ignored) {
            }
        }
        return out.toByteArray();
    }

    private static int indexOfZero(byte[] b, int from) {
        for (int i = from; i < b.length; i++) {
            if (b[i] == 0) return i;
        }
        return -1;
    }

    private static String stripNul(String s) {
        int start = 0;
        int end = s.length();
        while (start < end && s.charAt(start) == '\u0000') start++;
        while (end > start && s.charAt(end - 1) == '\u0000') end--;
        return s.substring(start, end);
    }

    private static long readU32BE(byte[] b, int p) {
        return ((long) (b[p] & 0xff) << 24)
                | ((long) (b[p + 1] & 0xff) << 16)
                | ((long) (b[p + 2] & 0xff) << 8)
                | (long) (b[p + 3] & 0xff);
    }

    private static int readU16LE(byte[] b, int p) {
        return (b[p] & 0xff) | ((b[p + 1] & 0xff) << 8);
    }

    private static long readU32LE(byte[] b, int p) {
        return ((long) (b[p + 3] & 0xff) << 24)
                | ((long) (b[p + 2] & 0xff) << 16)
                | ((long) (b[p + 1] & 0xff) << 8)
                | (long) (b[p] & 0xff);
    }

    private static String describe(Throwable t) {
        String m = t.getMessage();
        if (m == null || m.length() == 0) return t.getClass().getSimpleName();
        return m;
    }

    // ---------------------------------------------------------- dict data io

    private static final class DictData {
        private final RandomAccessFile raf;
        private final long length;
        private final byte[] full;
        private final long chunkLength;
        private final long[] chunkCompStart;
        private final int[] chunkCompSize;
        private final long chunkCount;
        private int cacheIndex = -1;
        private byte[] cacheData;

        private DictData(RandomAccessFile raf, long length, byte[] full,
                         long chunkLength, long[] chunkCompStart, int[] chunkCompSize,
                         long chunkCount) {
            this.raf = raf;
            this.length = length;
            this.full = full;
            this.chunkLength = chunkLength;
            this.chunkCompStart = chunkCompStart;
            this.chunkCompSize = chunkCompSize;
            this.chunkCount = chunkCount;
        }

        static DictData open(String base) throws IOException {
            File dz = new File(base + ".dict.dz");
            if (dz.isFile()) return openDictzip(dz);
            File plain = new File(base + ".dict");
            if (!plain.isFile()) {
                throw new IOException("不是 StarDict 词典：缺少 .dict / .dict.dz");
            }
            RandomAccessFile raf = new RandomAccessFile(plain, "r");
            return new DictData(raf, raf.length(), null, 0, null, null, 0);
        }

        private static DictData openDictzip(File dz) throws IOException {
            RandomAccessFile raf = new RandomAccessFile(dz, "r");
            try {
                long fileLen = raf.length();
                if (fileLen < 18) throw new IOException("dictzip 文件不完整");
                raf.seek(fileLen - 8);
                byte[] tail = new byte[8];
                raf.readFully(tail);
                long isize = readU32LE(tail, 4);
                raf.seek(0);
                byte[] head = new byte[10];
                raf.readFully(head);
                if ((head[0] & 0xff) != 0x1f || (head[1] & 0xff) != 0x8b
                        || (head[2] & 0xff) != 8) {
                    throw new IOException("不是有效的 gzip/dictzip 文件");
                }
                int flg = head[3] & 0xff;
                if ((flg & 0x04) == 0) {
                    // 没有 FEXTRA，只能整文件解压。
                    raf.close();
                    byte[] all = readGzip(dz, (int) MAX_DECOMPRESSED);
                    if (all.length > MAX_DECOMPRESSED) {
                        throw new IOException("dictzip 解压后超过 256MB");
                    }
                    return new DictData(null, all.length, all, 0, null, null, 0);
                }
                byte[] xlenB = new byte[2];
                raf.readFully(xlenB);
                int xlen = readU16LE(xlenB, 0);
                if (xlen > 65535) throw new IOException("dictzip 扩展头异常");
                byte[] extra = new byte[xlen];
                raf.readFully(extra);
                if ((flg & 0x08) != 0) skipZeroTerminated(raf);
                if ((flg & 0x10) != 0) skipZeroTerminated(raf);
                if ((flg & 0x02) != 0) raf.skipBytes(2);
                long dataStart = raf.getFilePointer();

                int raPos = -1;
                int raLen = 0;
                int p = 0;
                while (p + 4 <= extra.length) {
                    int si1 = extra[p] & 0xff;
                    int si2 = extra[p + 1] & 0xff;
                    int len = readU16LE(extra, p + 2);
                    p += 4;
                    if (p + len > extra.length) break;
                    if (si1 == 'R' && si2 == 'A') {
                        raPos = p;
                        raLen = len;
                    }
                    p += len;
                }
                if (raPos < 0 || raLen < 6) {
                    raf.close();
                    byte[] all = readGzip(dz, 256 * 1024 * 1024);
                    if (all.length > MAX_DECOMPRESSED) {
                        throw new IOException("dictzip 解压后超过 256MB");
                    }
                    return new DictData(null, all.length, all, 0, null, null, 0);
                }
                long ver = readU16LE(extra, raPos);
                long chlen = readU16LE(extra, raPos + 2);
                long chcnt = readU16LE(extra, raPos + 4);
                if (ver != 1 || chlen <= 0 || chcnt <= 0 || chcnt > MAX_CHUNKS) {
                    throw new IOException("dictzip RA 扩展头异常");
                }
                if (raLen < 6 + chcnt * 2) {
                    throw new IOException("dictzip 块表不完整");
                }
                if (isize > MAX_DECOMPRESSED) {
                    throw new IOException("dictzip 解压后超过 256MB");
                }
                if (isize == 0) isize = chcnt * chlen;
                long[] starts = new long[(int) chcnt];
                int[] sizes = new int[(int) chcnt];
                long at = dataStart;
                for (int i = 0; i < (int) chcnt; i++) {
                    int cs = readU16LE(extra, raPos + 6 + i * 2);
                    starts[i] = at;
                    sizes[i] = cs;
                    at += cs;
                    if (at > fileLen) {
                        throw new IOException("dictzip 块表超出文件长度");
                    }
                }
                if (at + 8 > fileLen) {
                    throw new IOException("dictzip 文件不完整");
                }
                return new DictData(raf, isize, null, chlen, starts, sizes, chcnt);
            } catch (IOException e) {
                try {
                    raf.close();
                } catch (IOException ignored) {
                }
                throw e;
            } catch (RuntimeException e) {
                try {
                    raf.close();
                } catch (IOException ignored) {
                }
                throw new IOException("读取 dictzip 失败：" + describe(e));
            }
        }

        private static void skipZeroTerminated(RandomAccessFile raf) throws IOException {
            int guard = 0;
            while (raf.read() != 0) {
                if (++guard > 65536) throw new IOException("gzip 头部异常");
            }
        }

        long length() {
            return length;
        }

        byte[] read(long offset, int size) throws IOException {
            if (offset < 0 || size < 0 || offset + size > length) {
                throw new IOException("记录越界：offset=" + offset + " size=" + size);
            }
            if (size > MAX_RECORD_BYTES) {
                throw new IOException("单条记录过大：" + size);
            }
            if (size == 0) return new byte[0];
            if (full != null) {
                return Arrays.copyOfRange(full, (int) offset, (int) offset + size);
            }
            if (chunkCompStart == null) {
                byte[] b = new byte[size];
                raf.seek(offset);
                raf.readFully(b);
                return b;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream(size);
            long end = offset + size;
            int first = (int) (offset / chunkLength);
            int last = (int) ((end - 1) / chunkLength);
            for (int c = first; c <= last; c++) {
                byte[] chunk = chunk(c);
                long chunkStart = c * chunkLength;
                int from = (int) Math.max(0, offset - chunkStart);
                int to = (int) Math.min(chunk.length, end - chunkStart);
                if (to > from) out.write(chunk, from, to - from);
            }
            return out.toByteArray();
        }

        private byte[] chunk(int index) throws IOException {
            if (cacheIndex == index && cacheData != null) return cacheData;
            if (index < 0 || index >= chunkCount) {
                throw new IOException("dictzip 块号越界：" + index);
            }
            int compSize = chunkCompSize[index];
            if (compSize < 0 || compSize > MAX_CHUNK_COMPRESSED) {
                throw new IOException("dictzip 块长度异常");
            }
            long expectedLong = Math.min(chunkLength, length - index * chunkLength);
            if (expectedLong < 0) expectedLong = 0;
            int expected = (int) expectedLong;
            byte[] comp = new byte[compSize];
            raf.seek(chunkCompStart[index]);
            raf.readFully(comp);
            Inflater inf = new Inflater(true);
            inf.setInput(comp);
            byte[] out = new byte[expected];
            int got = 0;
            try {
                while (got < expected && !inf.finished()) {
                    int n;
                    try {
                        n = inf.inflate(out, got, expected - got);
                    } catch (DataFormatException e) {
                        throw new IOException("dictzip 块数据损坏：" + e.getMessage());
                    }
                    if (n == 0) {
                        if (inf.needsInput() || inf.needsDictionary()) break;
                    } else {
                        got += n;
                    }
                }
            } finally {
                inf.end();
            }
            if (got != expected) {
                throw new IOException("dictzip 块解压长度不符：期望 " + expected + "，实际 " + got);
            }
            cacheIndex = index;
            cacheData = out;
            return out;
        }

        void close() {
            cacheData = null;
            if (raf != null) {
                try {
                    raf.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    // ------------------------------------------------------------- html/text

    static String htmlToText(String s) {
        if (s == null) return "";
        s = s.replaceAll("(?is)<script[^>]*>.*?</script>", " ");
        s = s.replaceAll("(?is)<style[^>]*>.*?</style>", " ");
        s = s.replaceAll("(?s)<!--.*?-->", " ");
        s = s.replaceAll("(?i)<\\s*br\\s*/?\\s*>", "\n");
        s = s.replaceAll("(?i)</\\s*(p|div|li|tr|h[1-6]|table|ul|ol|blockquote|"
                + "section|article|header|footer|pre)\\s*>", "\n");
        s = s.replaceAll("(?s)<[^>]*>", " ");
        s = decodeEntities(s);
        s = s.replace('\u00a0', ' ');
        s = s.replaceAll("[\\t\\f\\r\\u000b]+", " ");
        s = s.replaceAll(" *\\n *", "\n");
        s = s.replaceAll("\\n{3,}", "\n\n");
        s = s.replaceAll(" {2,}", " ");
        return s.trim();
    }

    static String decodeEntities(String s) {
        int amp = s.indexOf('&');
        if (amp < 0) return s;
        StringBuilder out = new StringBuilder(s.length());
        int i = 0;
        while (i < s.length()) {
            char c = s.charAt(i);
            if (c != '&') {
                out.append(c);
                i++;
                continue;
            }
            int semi = s.indexOf(';', i + 1);
            if (semi < 0 || semi - i > 12) {
                out.append(c);
                i++;
                continue;
            }
            String name = s.substring(i + 1, semi);
            String rep = entity(name);
            if (rep == null) {
                out.append(c);
                i++;
            } else {
                out.append(rep);
                i = semi + 1;
            }
        }
        return out.toString();
    }

    private static String entity(String name) {
        if (name.length() == 0) return null;
        if (name.charAt(0) == '#') {
            int cp = -1;
            try {
                if (name.length() > 1 && (name.charAt(1) == 'x' || name.charAt(1) == 'X')) {
                    cp = Integer.parseInt(name.substring(2), 16);
                } else {
                    cp = Integer.parseInt(name.substring(1), 10);
                }
            } catch (NumberFormatException e) {
                return null;
            }
            if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
                return "\ufffd";
            }
            return new String(Character.toChars(cp));
        }
        if (name.equals("amp")) return "&";
        if (name.equals("lt")) return "<";
        if (name.equals("gt")) return ">";
        if (name.equals("quot")) return "\"";
        if (name.equals("apos")) return "'";
        if (name.equals("nbsp")) return " ";
        if (name.equals("ensp") || name.equals("emsp") || name.equals("thinsp")) return " ";
        if (name.equals("mdash")) return "\u2014";
        if (name.equals("ndash")) return "\u2013";
        if (name.equals("hellip")) return "\u2026";
        if (name.equals("lsquo")) return "\u2018";
        if (name.equals("rsquo")) return "\u2019";
        if (name.equals("ldquo")) return "\u201c";
        if (name.equals("rdquo")) return "\u201d";
        return null;
    }
}
