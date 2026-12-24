package com.ldleread.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.Adler32;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

/**
 * MDX 1.2 / 2.0 只读解析器（不含加密字典）。
 *
 * 布局参考 xwang/mdict-analysis 与 writemdict 的反向文档：
 *   头部：4 字节大端长度 + UTF-16LE XML + 4 字节小端 Adler32
 *   关键字段：块数 / 词条数 / 索引长度 / 索引 + 关键字块
 *   记录段：记录块索引 + 记录块
 * 数字宽度：1.x 为 4 字节，2.x 为 8 字节，均大端。
 * 数据块压缩：0 不压缩 / 2 zlib / 3 LZ4；1（LZO）与任何加密块都报可读错误。
 */
public class MdxReader implements UserDict {

    private static final int MAX_HEADER_BYTES = 4 * 1024 * 1024;
    private static final int MAX_BLOCK_BYTES = 64 * 1024 * 1024;
    private static final int MAX_RECORD_BYTES = 8 * 1024 * 1024;
    private static final int MAX_RECORD_CHARS = 4000;
    private static final long MAX_ENTRIES = 5000000L;
    private static final long MAX_KEY_CHARS = 64L * 1024 * 1024;

    private static final Pattern ATTR_RE = Pattern.compile(
            "([A-Za-z_][A-Za-z0-9_.-]*)\\s*=\\s*\"([^\"]*)\"");
    private static final Pattern ENCODING_EL_RE = Pattern.compile(
            "(?is)<Encoding\\s*>(.*?)</Encoding>");

    private RandomAccessFile file;
    private String sourceName = "MDX";
    private String dictTitle = "";
    private Charset charset = Charset.forName("UTF-8");
    private boolean utf16;
    private int numberWidth = 4;
    private boolean v2;
    private String[] keys = new String[0];
    private long[] offsets = new long[0];
    private long entryCount;
    private int[] exactOrder;
    private int[] lowerOrder;
    private String[] lowerKeys;
    private long[] recStart;
    private long[] recCompStart;
    private long[] recCompSize;
    private long[] recDecompSize;
    private long recDataOffset;
    private byte[] cachedBlock;
    private int cachedBlockIndex = -1;

    @Override
    public void open(File f) throws Exception {
        close();
        if (f == null || !f.isFile()) {
            throw new IOException("词典文件不存在：" + (f == null ? "null" : f.getPath()));
        }
        sourceName = f.getName();
        RandomAccessFile raf = new RandomAccessFile(f, "r");
        file = raf;
        try {
            readHeaderSection();
            readKeySection();
            readRecordIndex();
            exactOrder = buildExactOrder();
            if (dictTitle == null || dictTitle.trim().length() == 0) {
                dictTitle = stripExtension(sourceName);
            }
        } catch (IOException e) {
            close();
            if (e.getMessage() == null || e.getMessage().length() == 0) {
                throw new IOException("MDX 文件不完整：" + e.getClass().getSimpleName());
            }
            throw e;
        } catch (RuntimeException e) {
            close();
            throw new IOException("读取 MDX 失败：" + describe(e));
        } catch (Exception e) {
            close();
            throw new IOException("读取 MDX 失败：" + describe(e));
        }
    }

    @Override
    public String lookup(String word) {
        if (file == null || word == null) return null;
        try {
            int idx = findExact(word);
            if (idx < 0) idx = findIgnoreCase(word);
            if (idx < 0) return null;
            byte[] raw = recordBytes(idx);
            String text = decodeText(raw, 0, raw.length);
            text = htmlToText(stripNul(text));
            if (text.length() > MAX_RECORD_CHARS) {
                text = text.substring(0, MAX_RECORD_CHARS);
            }
            return text;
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
        return entryCount;
    }

    @Override
    public List<String> headwords(int limit) {
        if (limit <= 0 || keys.length == 0) return Collections.emptyList();
        int n = Math.min(limit, keys.length);
        List<String> out = new ArrayList<String>(n);
        for (int i = 0; i < n; i++) out.add(keys[i]);
        return out;
    }

    @Override
    public void close() {
        RandomAccessFile raf = file;
        file = null;
        cachedBlock = null;
        cachedBlockIndex = -1;
        if (raf != null) {
            try {
                raf.close();
            } catch (IOException ignored) {
            }
        }
    }

    // ---------------------------------------------------------------- header

    private void readHeaderSection() throws IOException {
        long len = file.length();
        if (len < 16) throw new IOException("MDX 文件不完整：长度 " + len + " 字节");
        int headerLen = readIntBE();
        if (headerLen <= 0 || headerLen > MAX_HEADER_BYTES) {
            throw new IOException("MDX 头部长度异常：" + headerLen);
        }
        if (8L + headerLen + 4L > len) {
            throw new IOException("MDX 文件不完整：头部被截断");
        }
        byte[] hb = new byte[headerLen];
        file.readFully(hb);
        int expected = readIntLE();
        if ((int) adler(hb) != expected) {
            throw new IOException("MDX 头部 Adler32 校验失败");
        }
        String header = new String(hb, "UTF-16LE");
        int end = header.length();
        while (end > 0 && header.charAt(end - 1) == '\u0000') end--;
        header = header.substring(0, end);

        Map<String, String> attrs = parseAttrs(header);

        String enc = attrs.get("Encrypted");
        int encrypted = 0;
        if (enc != null) {
            String v = enc.trim();
            if (v.length() == 0 || v.equalsIgnoreCase("no")) {
                encrypted = 0;
            } else if (v.equalsIgnoreCase("yes")) {
                encrypted = 1;
            } else {
                try {
                    encrypted = Integer.parseInt(v);
                } catch (NumberFormatException e) {
                    encrypted = 1;
                }
            }
        }
        String encryptionMethod = attrs.get("EncryptionMethod");
        if (encryptionMethod != null) {
            String m = encryptionMethod.trim();
            if (m.length() > 0 && !m.equals("0") && !m.equalsIgnoreCase("none")) {
                encrypted |= 1;
            }
        }
        if (encrypted != 0) {
            throw new IOException("encrypted MDX dictionary is not supported (Encrypted="
                    + encrypted + ")，请使用未加密版本");
        }

        String ver = attrs.get("GeneratedByEngineVersion");
        if (ver == null) {
            throw new IOException("不是有效的 MDX：缺少 GeneratedByEngineVersion");
        }
        double version;
        try {
            version = Double.parseDouble(ver.trim());
        } catch (NumberFormatException e) {
            throw new IOException("MDX 版本号无法识别：" + ver);
        }
        if (version >= 3.0) {
            throw new IOException("暂不支持 MDX 3.0 格式（版本 " + ver + "）");
        }
        v2 = version >= 2.0;
        numberWidth = v2 ? 8 : 4;

        String encoding = attrs.get("Encoding");
        if (encoding == null) {
            Matcher m = ENCODING_EL_RE.matcher(header);
            if (m.find()) encoding = m.group(1);
        }
        charset = resolveCharset(encoding);
        utf16 = charset.name().equalsIgnoreCase("UTF-16LE")
                || charset.name().equalsIgnoreCase("UTF-16");

        String t = attrs.get("Title");
        if (t != null) {
            t = t.trim();
            if (t.length() > 0) dictTitle = htmlToText(t);
        }
    }

    private static Charset resolveCharset(String raw) {
        String enc = raw == null ? "" : raw.trim();
        if (enc.length() == 0) return Charset.forName("UTF-8");
        String up = enc.toUpperCase(Locale.ROOT).replace('_', '-');
        if (up.equals("UTF8") || up.equals("UTF-8")) return Charset.forName("UTF-8");
        if (up.equals("UTF16") || up.equals("UTF-16") || up.equals("UTF-16LE")) {
            return Charset.forName("UTF-16LE");
        }
        if (up.equals("GBK") || up.equals("GB2312") || up.equals("GB18030")) {
            return Charset.forName("GB18030");
        }
        if (up.equals("BIG5") || up.equals("BIG-5")) return Charset.forName("Big5");
        try {
            return Charset.forName(enc);
        } catch (Exception e) {
            return Charset.forName("UTF-8");
        }
    }

    private static Map<String, String> parseAttrs(String header) {
        Map<String, String> map = new HashMap<String, String>();
        Matcher m = ATTR_RE.matcher(header);
        while (m.find()) {
            map.put(m.group(1), m.group(2));
        }
        return map;
    }

    // ------------------------------------------------------------ key section

    private void readKeySection() throws IOException {
        int width = numberWidth;
        int numbers = v2 ? 5 : 4;
        byte[] head = new byte[numbers * width + (v2 ? 4 : 0)];
        file.readFully(head);
        if (v2) {
            int expected = (int) readU32BE(head, numbers * width);
            byte[] body = Arrays.copyOfRange(head, 0, numbers * width);
            if ((int) adler(body) != expected) {
                throw new IOException("MDX 关键字段 Adler32 校验失败");
            }
        }
        int p = 0;
        long numBlocks = readNumBE(head, p, width);
        p += width;
        entryCount = readNumBE(head, p, width);
        p += width;
        long indexDecomp = -1;
        if (v2) {
            indexDecomp = readNumBE(head, p, width);
            p += width;
        }
        long indexComp = readNumBE(head, p, width);
        p += width;
        long keyBlocksBytes = readNumBE(head, p, width);

        if (numBlocks < 0 || numBlocks > MAX_ENTRIES) {
            throw new IOException("MDX 关键字块数异常：" + numBlocks);
        }
        if (entryCount < 0 || entryCount > MAX_ENTRIES) {
            throw new IOException("MDX 词条数异常：" + entryCount);
        }
        if (indexComp < 0 || indexComp > MAX_BLOCK_BYTES + 16L) {
            throw new IOException("MDX 关键字索引长度异常：" + indexComp);
        }
        if (keyBlocksBytes < 0 || keyBlocksBytes > MAX_ENTRIES * 1024L) {
            throw new IOException("MDX 关键字块总长度异常：" + keyBlocksBytes);
        }

        byte[] info;
        byte[] comp = new byte[(int) indexComp];
        file.readFully(comp);
        if (v2) {
            info = inflateBlock(comp, indexDecomp);
            if (indexDecomp >= 0 && info.length != indexDecomp) {
                throw new IOException("MDX 关键字索引解压长度不符");
            }
        } else {
            info = comp;
        }

        long[] blockComp = new long[(int) numBlocks];
        long[] blockDecomp = new long[(int) numBlocks];
        int pos = 0;
        int unit = utf16 ? 2 : 1;
        int term = v2 ? unit : 0;
        long counted = 0;
        for (int b = 0; b < (int) numBlocks; b++) {
            counted += readNumBE(info, pos, width);
            pos += width;
            requireBytes(info, pos, v2 ? 2 : 1);
            int firstSize = v2 ? readU16BE(info, pos) : (info[pos] & 0xff);
            pos += v2 ? 2 : 1;
            requireBytes(info, pos, firstSize * unit + term);
            pos += firstSize * unit + term;
            requireBytes(info, pos, v2 ? 2 : 1);
            int lastSize = v2 ? readU16BE(info, pos) : (info[pos] & 0xff);
            pos += v2 ? 2 : 1;
            requireBytes(info, pos, lastSize * unit + term);
            pos += lastSize * unit + term;
            requireBytes(info, pos, width * 2);
            blockComp[b] = readNumBE(info, pos, width);
            pos += width;
            blockDecomp[b] = readNumBE(info, pos, width);
            pos += width;
            if (blockComp[b] < 0 || blockComp[b] > MAX_BLOCK_BYTES + 16L
                    || blockDecomp[b] < 0 || blockDecomp[b] > MAX_BLOCK_BYTES) {
                throw new IOException("MDX 关键字块 " + b + " 长度异常");
            }
        }
        if (pos != info.length) {
            for (int i = pos; i < info.length; i++) {
                if (info[i] != 0) throw new IOException("MDX 关键字索引有多余字节");
            }
        }
        if (counted != entryCount) {
            throw new IOException("MDX 关键字索引词条数不一致：" + counted + " / " + entryCount);
        }

        long declaredTotal = 0;
        for (int b = 0; b < (int) numBlocks; b++) declaredTotal += blockComp[b];
        if (declaredTotal != keyBlocksBytes) {
            throw new IOException("MDX 关键字块总长度不一致");
        }

        List<String> keyList = new ArrayList<String>((int) Math.min(entryCount, 65536));
        List<Long> offList = new ArrayList<Long>((int) Math.min(entryCount, 65536));
        long chars = 0;
        for (int b = 0; b < (int) numBlocks; b++) {
            byte[] cb = new byte[(int) blockComp[b]];
            file.readFully(cb);
            byte[] kb = inflateBlock(cb, blockDecomp[b]);
            int kp = 0;
            while (kp < kb.length) {
                if (kp + width > kb.length) break;
                long off = readNumBE(kb, kp, width);
                kp += width;
                int start = kp;
                int stop = indexOfTerm(kb, start);
                if (stop < 0) {
                    throw new IOException("MDX 关键字块缺少终止符");
                }
                String key = decodeText(kb, start, stop - start);
                kp = stop + unit;
                if (key.length() == 0 && off == 0) break;
                keyList.add(key);
                offList.add(Long.valueOf(off));
                chars += key.length();
                if (keyList.size() > MAX_ENTRIES || chars > MAX_KEY_CHARS) {
                    throw new IOException("MDX 词条数量或关键字总长度超出限制");
                }
            }
        }
        if (keyList.size() != entryCount) {
            throw new IOException("MDX 词条数与索引不符：" + keyList.size() + " / " + entryCount);
        }
        keys = keyList.toArray(new String[keyList.size()]);
        offsets = new long[offList.size()];
        for (int i = 0; i < offsets.length; i++) offsets[i] = offList.get(i).longValue();
    }

    // -------------------------------------------------------- record section

    private void readRecordIndex() throws IOException {
        int width = numberWidth;
        byte[] head = new byte[width * 4];
        file.readFully(head);
        long numBlocks = readNumBE(head, 0, width);
        long numEntries = readNumBE(head, width, width);
        long indexLen = readNumBE(head, width * 2, width);
        long blocksLen = readNumBE(head, width * 3, width);

        if (numBlocks < 0 || numBlocks > MAX_ENTRIES) {
            throw new IOException("MDX 记录块数异常：" + numBlocks);
        }
        if (numEntries != entryCount) {
            throw new IOException("MDX 记录数与词条数不一致：" + numEntries + " / " + entryCount);
        }
        if (indexLen != numBlocks * width * 2L) {
            throw new IOException("MDX 记录索引长度异常：" + indexLen);
        }
        long remaining = file.length() - file.getFilePointer();
        if (blocksLen < 0 || blocksLen > remaining) {
            throw new IOException("MDX 文件不完整：记录块被截断");
        }

        int nb = (int) numBlocks;
        recCompSize = new long[nb];
        recDecompSize = new long[nb];
        recCompStart = new long[nb];
        recStart = new long[nb + 1];
        long compAt = 0;
        long decompAt = 0;
        for (int i = 0; i < nb; i++) {
            byte[] pair = new byte[width * 2];
            file.readFully(pair);
            long c = readNumBE(pair, 0, width);
            long d = readNumBE(pair, width, width);
            if (c < 0 || c > MAX_BLOCK_BYTES + 16L || d < 0 || d > MAX_BLOCK_BYTES) {
                throw new IOException("MDX 记录块 " + i + " 长度异常");
            }
            recCompSize[i] = c;
            recDecompSize[i] = d;
            recCompStart[i] = compAt;
            compAt += c;
            recStart[i] = decompAt;
            decompAt += d;
            if (decompAt < 0) throw new IOException("MDX 记录总长度溢出");
        }
        recStart[nb] = decompAt;
        if (compAt != blocksLen) {
            throw new IOException("MDX 记录块总长度不一致");
        }
        recDataOffset = file.getFilePointer();
    }

    // --------------------------------------------------------------- lookup

    private int findExact(String word) {
        return search(exactOrder, keys, word);
    }

    private int findIgnoreCase(String word) {
        if (lowerOrder == null) {
            lowerKeys = new String[keys.length];
            for (int i = 0; i < keys.length; i++) {
                lowerKeys[i] = keys[i].toLowerCase(Locale.ROOT);
            }
            lowerOrder = buildOrder(lowerKeys);
        }
        return search(lowerOrder, lowerKeys, word.toLowerCase(Locale.ROOT));
    }

    private static int search(int[] order, String[] source, String word) {
        int lo = 0;
        int hi = order.length - 1;
        while (lo <= hi) {
            int mid = (lo + hi) >>> 1;
            int c = source[order[mid]].compareTo(word);
            if (c < 0) {
                lo = mid + 1;
            } else if (c > 0) {
                hi = mid - 1;
            } else {
                return order[mid];
            }
        }
        return -1;
    }

    private int[] buildExactOrder() {
        return buildOrder(keys);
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

    private byte[] recordBytes(int idx) throws IOException {
        long off = offsets[idx];
        int b = blockFor(off);
        if (b < 0) return new byte[0];
        byte[] block = loadRecordBlock(b);
        long base = recStart[b];
        long blockEnd = recStart[b + 1];
        int start = (int) (off - base);
        long next = idx + 1 < offsets.length ? offsets[idx + 1] : blockEnd;
        long endAbs = Math.min(next, blockEnd);
        int end = (int) (endAbs - base);
        if (start < 0) start = 0;
        if (start > block.length) return new byte[0];
        if (end < start) end = start;
        if (end > block.length) end = block.length;
        if (end - start > MAX_RECORD_BYTES) end = start + MAX_RECORD_BYTES;
        return Arrays.copyOfRange(block, start, end);
    }

    private int blockFor(long offset) {
        int lo = 0;
        int hi = recStart.length - 2;
        while (lo <= hi) {
            int mid = (lo + hi) >>> 1;
            if (offset < recStart[mid]) {
                hi = mid - 1;
            } else if (offset >= recStart[mid + 1]) {
                lo = mid + 1;
            } else {
                return mid;
            }
        }
        return -1;
    }

    private byte[] loadRecordBlock(int index) throws IOException {
        if (cachedBlock != null && cachedBlockIndex == index) return cachedBlock;
        file.seek(recDataOffset + recCompStart[index]);
        byte[] comp = new byte[(int) recCompSize[index]];
        file.readFully(comp);
        byte[] data = inflateBlock(comp, recDecompSize[index]);
        cachedBlock = data;
        cachedBlockIndex = index;
        return data;
    }

    // -------------------------------------------------------- block decoding

    private static byte[] inflateBlock(byte[] block, long expected) throws IOException {
        if (block.length < 8) throw new IOException("MDX 数据块过短");
        long info = readU32LE(block, 0);
        int method = (int) (info & 0xf);
        int encryption = (int) ((info >>> 4) & 0xf);
        if (encryption != 0) {
            throw new IOException("encrypted MDX block is not supported");
        }
        long wantAdler = readU32BE(block, 4);
        if (expected > MAX_BLOCK_BYTES) {
            throw new IOException("MDX 数据块解压长度超限：" + expected);
        }
        byte[] comp = Arrays.copyOfRange(block, 8, block.length);
        byte[] data;
        if (method == 0) {
            data = comp;
        } else if (method == 2) {
            data = zlibDecompress(comp);
        } else if (method == 3) {
            data = lz4Decompress(comp, expected);
        } else if (method == 1) {
            throw new IOException("MDX 使用了 LZO 压缩，暂不支持");
        } else {
            throw new IOException("MDX 未知压缩方式：" + method);
        }
        if (data.length > MAX_BLOCK_BYTES) {
            throw new IOException("MDX 数据块解压后过大");
        }
        if (expected >= 0 && data.length != expected) {
            throw new IOException("MDX 数据块解压长度不符：期望 " + expected
                    + "，实际 " + data.length);
        }
        if (adler(data) != wantAdler) {
            throw new IOException("MDX 数据块 Adler32 校验失败");
        }
        return data;
    }

    private static byte[] zlibDecompress(byte[] comp) throws IOException {
        Inflater inf = new Inflater(false);
        inf.setInput(comp);
        ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(256, comp.length * 2));
        byte[] buf = new byte[8192];
        try {
            while (!inf.finished()) {
                int n;
                try {
                    n = inf.inflate(buf);
                } catch (DataFormatException e) {
                    throw new IOException("MDX zlib 数据损坏：" + e.getMessage());
                }
                if (n == 0) {
                    if (inf.needsInput() || inf.needsDictionary()) break;
                    continue;
                }
                out.write(buf, 0, n);
                if (out.size() > MAX_BLOCK_BYTES) {
                    throw new IOException("MDX zlib 解压后过大");
                }
            }
        } finally {
            inf.end();
        }
        return out.toByteArray();
    }

    private static byte[] lz4Decompress(byte[] src, long expected) throws IOException {
        if (expected < 0 || expected > MAX_BLOCK_BYTES) {
            throw new IOException("MDX LZ4 块长度未知或超限");
        }
        byte[] out = new byte[(int) expected];
        int ip = 0;
        int op = 0;
        int n = src.length;
        while (ip < n) {
            int token = src[ip++] & 0xff;
            int literals = token >>> 4;
            if (literals == 15) {
                int b;
                do {
                    if (ip >= n) throw new IOException("MDX LZ4 数据被截断");
                    b = src[ip++] & 0xff;
                    literals += b;
                } while (b == 255);
            }
            if (literals > n - ip || literals > out.length - op) {
                throw new IOException("MDX LZ4 字面量长度异常");
            }
            System.arraycopy(src, ip, out, op, literals);
            ip += literals;
            op += literals;
            if (ip >= n) break;
            if (ip + 2 > n) throw new IOException("MDX LZ4 数据被截断");
            int offset = (src[ip] & 0xff) | ((src[ip + 1] & 0xff) << 8);
            ip += 2;
            if (offset == 0 || offset > op) {
                throw new IOException("MDX LZ4 回溯距离异常");
            }
            int match = token & 0xf;
            if (match == 15) {
                int b;
                do {
                    if (ip >= n) throw new IOException("MDX LZ4 数据被截断");
                    b = src[ip++] & 0xff;
                    match += b;
                } while (b == 255);
            }
            match += 4;
            if (match > out.length - op) {
                throw new IOException("MDX LZ4 匹配长度异常");
            }
            int from = op - offset;
            for (int k = 0; k < match; k++) {
                out[op++] = out[from + k];
            }
        }
        if (op != out.length) {
            throw new IOException("MDX LZ4 解压长度不符：期望 " + out.length + "，实际 " + op);
        }
        return out;
    }

    // --------------------------------------------------------------- helpers

    private String decodeText(byte[] b, int off, int len) {
        if (len <= 0) return "";
        try {
            return new String(b, off, len, charset);
        } catch (Exception e) {
            return new String(b, off, len, Charset.forName("UTF-8"));
        }
    }

    private int indexOfTerm(byte[] b, int from) {
        if (utf16) {
            for (int i = from; i + 1 < b.length; i += 2) {
                if (b[i] == 0 && b[i + 1] == 0) return i;
            }
            return -1;
        }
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

    private int readIntBE() throws IOException {
        byte[] b = new byte[4];
        file.readFully(b);
        return (int) readU32BE(b, 0);
    }

    private int readIntLE() throws IOException {
        byte[] b = new byte[4];
        file.readFully(b);
        return (int) readU32LE(b, 0);
    }

    private static long readNumBE(byte[] b, int p, int width) throws IOException {
        requireBytes(b, p, width);
        if (width == 8) {
            long hi = readU32BE(b, p);
            long lo = readU32BE(b, p + 4);
            long v = (hi << 32) | lo;
            if (v < 0) throw new IOException("MDX 长度字段溢出");
            return v;
        }
        return readU32BE(b, p);
    }

    private static void requireBytes(byte[] b, int p, int n) throws IOException {
        if (p < 0 || n < 0 || p + n > b.length) {
            throw new IOException("MDX 文件不完整：数据段被截断");
        }
    }

    private static int readU16BE(byte[] b, int p) {
        return ((b[p] & 0xff) << 8) | (b[p + 1] & 0xff);
    }

    private static long readU32BE(byte[] b, int p) {
        return ((long) (b[p] & 0xff) << 24)
                | ((long) (b[p + 1] & 0xff) << 16)
                | ((long) (b[p + 2] & 0xff) << 8)
                | (long) (b[p + 3] & 0xff);
    }

    private static long readU32LE(byte[] b, int p) {
        return ((long) (b[p + 3] & 0xff) << 24)
                | ((long) (b[p + 2] & 0xff) << 16)
                | ((long) (b[p + 1] & 0xff) << 8)
                | (long) (b[p] & 0xff);
    }

    private static long adler(byte[] b) {
        Adler32 a = new Adler32();
        a.update(b);
        return a.getValue();
    }

    private static String describe(Throwable t) {
        String m = t.getMessage();
        if (m == null || m.length() == 0) return t.getClass().getSimpleName();
        return m;
    }

    private static String stripExtension(String name) {
        int dot = name.lastIndexOf('.');
        return dot > 0 ? name.substring(0, dot) : name;
    }

    // ------------------------------------------------------------- html/text

    static String htmlToText(String s) {
        if (s == null) return "";
        s = s.replaceAll("(?is)<script[^>]*>.*?</script>", " ");
        s = s.replaceAll("(?is)<style[^>]*>.*?</style>", " ");
        s = s.replaceAll("(?s)<!--.*?-->", " ");
        // 保留词典排版结构,供前端分层渲染:词性/义项/例句/译文/派生。
        s = s.replaceAll("(?is)<li\\b[^>]*>", "\n\u0001L ");
        s = s.replaceAll("(?is)<font\\b[^>]*?color\\s*=\\s*[\"']?\\s*navy\\b[^>]*>",
                "\n\u0001E ");
        s = s.replaceAll("(?is)<font\\b[^>]*?color\\s*=\\s*[\"']?\\s*gray\\b[^>]*>",
                "\n\u0001T ");
        s = s.replaceAll("(?is)<font\\b[^>]*?color\\s*=\\s*[\"']?\\s*red\\b[^>]*>",
                "\n\u0001P ");
        s = s.replaceAll("(?is)<font\\b[^>]*?color\\s*=\\s*[\"']?\\s*green\\b[^>]*>",
                "\n\u0001D ");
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
