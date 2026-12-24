package com.ldleread.app;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;

/**
 * 无 DRM 的 EPUB 正文提取。只依赖 java.io / java.util.zip / javax.xml,不引用 android.*,
 * 桌面 javac 就能编译运行(方便单测)。
 *
 * 只取文字:不解析图片、样式、脚本;不联网;不碰任何加密内容。
 * 后续 MainActivity 用它把 EPUB 转成和 TXT 导入一样的「标题 + 正文」。
 */
public final class EpubParser {

    public static final class Chapter {
        public final String title;
        public final String text;

        public Chapter(String title, String text) {
            this.title = title == null ? "" : title;
            this.text = text == null ? "" : text;
        }
    }

    public static final class Book {
        public String title = "";
        public List<Chapter> chapters = new ArrayList<Chapter>();
        public String error;   // null=成功;not_epub / drm / empty / too_big
    }

    /** 正文总字数上限(字符)。超了直接放弃,避免把手机内存吃穿。 */
    public static final int MAX_TEXT_CHARS = 4000000;
    /** 单个 zip 条目的读取上限(字节)。比正文字符上限宽松,够放多字节文本。 */
    private static final int MAX_ENTRY_BYTES = 12000000;
    /** 小于这个词数的章节并入下一章。 */
    private static final int MIN_CHAPTER_WORDS = 60;
    private static final String CONTAINER = "META-INF/container.xml";
    private static final String ENCRYPTION = "META-INF/encryption.xml";
    private static final String DC_NS = "http://purl.org/dc/elements/1.1/";

    private EpubParser() { }

    private static final class TooBig extends Exception {
        private static final long serialVersionUID = 1L;

        TooBig() { super("too_big"); }
    }

    public static Book parse(File file) {
        Book book = new Book();
        if (file == null || !file.isFile()) return fail(book, "not_epub");
        ZipFile zip = null;
        try {
            zip = new ZipFile(file);
            String baseName = file.getName();
            int dot = baseName.lastIndexOf('.');
            book.title = dot > 0 ? baseName.substring(0, dot) : baseName;

            // 1. 加密/DRM:只要出现 EncryptionMethod 就当有 DRM,宁可误拒。
            String enc = readText(zip, ENCRYPTION, 262144);
            if (enc != null && enc.indexOf("EncryptionMethod") >= 0) return fail(book, "drm");

            // 2. container.xml → OPF 路径
            String container = readText(zip, CONTAINER, 262144);
            if (container == null) return fail(book, "not_epub");
            String opfPath = containerRootFile(container);
            if (opfPath == null || opfPath.isEmpty()) return fail(book, "not_epub");

            // 3. OPF
            String opfXml = readText(zip, opfPath, 1048576);
            if (opfXml == null) return fail(book, "not_epub");
            Document opf = parseXml(opfXml);
            if (opf == null) return fail(book, "not_epub");

            String dcTitle = dcTitle(opf);
            if (dcTitle != null && dcTitle.length() > 0) book.title = dcTitle;

            Map<String, Item> items = manifest(opf, opfPath);
            List<String> spine = spineIds(opf);
            String tocId = spineToc(opf);

            // 4. 目录:EPUB3 nav 优先,其次 EPUB2 ncx
            Map<String, String> toc = new LinkedHashMap<String, String>();
            for (Item it : items.values()) {
                if (it.nav) {
                    String html = readText(zip, it.path, MAX_ENTRY_BYTES);
                    if (html != null) toc.putAll(parseNavToc(html, it.path));
                    if (!toc.isEmpty()) break;
                }
            }
            if (toc.isEmpty()) {
                Item ncx = items.get(tocId);
                if (ncx == null) {
                    for (Item it : items.values()) {
                        if ("application/x-dtbncx+xml".equalsIgnoreCase(it.mediaType)) { ncx = it; break; }
                    }
                }
                if (ncx != null) {
                    String xml = readText(zip, ncx.path, MAX_ENTRY_BYTES);
                    if (xml != null) toc.putAll(parseNcxToc(xml, ncx.path));
                }
            }

            // 5. 按 spine 顺序抽正文。TOC 只用来定标题,不改顺序。
            List<Chapter> chapters = new ArrayList<Chapter>();
            int totalChars = 0;
            for (int i = 0; i < spine.size(); i++) {
                Item it = items.get(spine.get(i));
                if (it == null || !it.readable) continue;
                String html = readText(zip, it.path, MAX_ENTRY_BYTES);
                if (html == null) continue;
                String text = htmlToText(html);
                if (text.length() == 0) continue;
                totalChars += text.length();
                if (totalChars > MAX_TEXT_CHARS) throw new TooBig();
                String title = toc.get(it.path);
                if (title == null || title.length() == 0) title = firstHeading(html);
                if (title == null || title.length() == 0) title = "第" + (i + 1) + "部分";
                chapters.add(new Chapter(title, text));
            }
            if (chapters.isEmpty()) return fail(book, "empty");
            mergeShort(chapters);
            book.chapters = chapters;
            return book;
        } catch (TooBig e) {
            return fail(book, "too_big");
        } catch (Exception e) {
            return fail(book, "not_epub");
        } finally {
            if (zip != null) {
                try { zip.close(); } catch (Exception ignored) { }
            }
        }
    }

    private static Book fail(Book b, String error) {
        b.error = error;
        b.chapters = new ArrayList<Chapter>();
        return b;
    }

    /* ---------------- zip 读取 ---------------- */

    private static String readText(ZipFile zip, String path, int maxBytes) throws IOException, TooBig {
        if (path == null) return null;
        ZipEntry entry = zip.getEntry(path);
        if (entry == null || entry.isDirectory()) return null;
        long size = entry.getSize();
        if (size > maxBytes) throw new TooBig();
        InputStream in = zip.getInputStream(entry);
        try {
            byte[] buf = new byte[8192];
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            int n, total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > maxBytes) throw new TooBig();
                out.write(buf, 0, n);
            }
            String s = new String(out.toByteArray(), StandardCharsets.UTF_8);
            if (s.length() > 0 && s.charAt(0) == '\uFEFF') s = s.substring(1);
            return s;
        } finally {
            try { in.close(); } catch (Exception ignored) { }
        }
    }

    /* ---------------- 路径 ---------------- */

    // 相对 href(可能带 %20、#锚)按基文件所在目录解析,规范化后必须在包内。
    private static String resolve(String basePath, String href) {
        if (href == null) return null;
        String h = href.trim();
        int hash = h.indexOf('#');
        if (hash >= 0) h = h.substring(0, hash);
        if (h.length() == 0) return null;
        h = h.replace('\\', '/');
        if (h.startsWith("/")) h = h.substring(1);
        h = urlDecode(h);
        if (h.indexOf(':') >= 0) return null;      // 绝对 URL / 盘符一律不认
        String dir = basePath != null && basePath.lastIndexOf('/') >= 0
                ? basePath.substring(0, basePath.lastIndexOf('/') + 1) : "";
        return normalize(dir + h);
    }

    // 逐段消掉 . 和 ..;越过包根就是穿越,返回 null。
    private static String normalize(String path) {
        String[] parts = path.split("/");
        ArrayList<String> out = new ArrayList<String>();
        for (int i = 0; i < parts.length; i++) {
            String p = parts[i];
            if (p.length() == 0 || ".".equals(p)) continue;
            if ("..".equals(p)) {
                if (out.isEmpty()) return null;
                out.remove(out.size() - 1);
            } else {
                out.add(p);
            }
        }
        if (out.isEmpty()) return null;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < out.size(); i++) {
            if (i > 0) sb.append('/');
            sb.append(out.get(i));
        }
        return sb.toString();
    }

    private static String urlDecode(String s) {
        if (s.indexOf('%') < 0) return s;
        try {
            return java.net.URLDecoder.decode(s.replace("+", "%2B"), "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }

    /* ---------------- XML ---------------- */

    private static Document parseXml(String xml) {
        try {
            DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
            f.setNamespaceAware(true);
            // XInclude 默认就是关的,不显式调 setXIncludeAware,免得老系统上方法缺失。
            f.setExpandEntityReferences(false);
            // 禁 DOCTYPE / 外部实体:EPUB 的 OPF 不需要它们,断了 XXE 与联网。
            try { f.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true); }
            catch (Exception ignored) { }
            try { f.setFeature("http://xml.org/sax/features/external-general-entities", false); }
            catch (Exception ignored) { }
            try { f.setFeature("http://xml.org/sax/features/external-parameter-entities", false); }
            catch (Exception ignored) { }
            // 用属性名而不是 XMLConstants 常量:Android 的 XMLConstants 没这两个字段,
            // 桌面 JDK 上生效,Android 上不认就抛异常,下面的 catch 吃掉。
            try { f.setAttribute("http://javax.xml.XMLConstants/property/accessExternalDTD", ""); }
            catch (Exception ignored) { }
            try { f.setAttribute("http://javax.xml.XMLConstants/property/accessExternalSchema", ""); }
            catch (Exception ignored) { }
            DocumentBuilder db = f.newDocumentBuilder();
            db.setEntityResolver(new org.xml.sax.EntityResolver() {
                public InputSource resolveEntity(String publicId, String systemId) {
                    return new InputSource(new ByteArrayInputStream(new byte[0]));
                }
            });
            return db.parse(new InputSource(new ByteArrayInputStream(
                    xml.getBytes(StandardCharsets.UTF_8))));
        } catch (Exception e) {
            return null;
        }
    }

    private static String containerRootFile(String containerXml) {
        Document doc = parseXml(containerXml);
        if (doc == null) return null;
        NodeList list = doc.getElementsByTagNameNS("*", "rootfile");
        String fallback = null;
        for (int i = 0; i < list.getLength(); i++) {
            Element e = (Element) list.item(i);
            String full = e.getAttribute("full-path");
            if (full == null || full.length() == 0) continue;
            String mt = e.getAttribute("media-type");
            if ("application/oebps-package+xml".equalsIgnoreCase(mt)) return normFull(full);
            if (fallback == null) fallback = full;
        }
        return normFull(fallback);
    }

    private static String normFull(String full) {
        if (full == null) return null;
        String p = full.replace('\\', '/');
        if (p.startsWith("/")) p = p.substring(1);
        return normalize(urlDecode(p));
    }

    private static String dcTitle(Document opf) {
        NodeList list = opf.getElementsByTagNameNS(DC_NS, "title");
        if (list.getLength() == 0) list = opf.getElementsByTagNameNS("*", "title");
        for (int i = 0; i < list.getLength(); i++) {
            String t = collapse(list.item(i).getTextContent());
            if (t.length() > 0) return t;
        }
        return null;
    }

    private static final class Item {
        String id;
        String path;         // 包内路径(已规范化);null 表示越界或非法
        String mediaType = "";
        boolean nav;
        boolean readable;    // 能按 HTML/XHTML 当正文读
    }

    private static Map<String, Item> manifest(Document opf, String opfPath) {
        Map<String, Item> map = new HashMap<String, Item>();
        NodeList list = opf.getElementsByTagNameNS("*", "item");
        for (int i = 0; i < list.getLength(); i++) {
            Element e = (Element) list.item(i);
            Item it = new Item();
            it.id = e.getAttribute("id");
            String href = e.getAttribute("href");
            it.path = resolve(opfPath, href);
            it.mediaType = e.getAttribute("media-type");
            String props = e.getAttribute("properties");
            it.nav = props != null && (" " + props + " ").indexOf(" nav ") >= 0;
            String mt = it.mediaType.toLowerCase();
            String lp = it.path == null ? "" : it.path.toLowerCase();
            it.readable = mt.indexOf("xhtml") >= 0 || mt.indexOf("html") >= 0
                    || lp.endsWith(".xhtml") || lp.endsWith(".html") || lp.endsWith(".htm");
            if (it.id != null && it.id.length() > 0) map.put(it.id, it);
        }
        return map;
    }

    private static List<String> spineIds(Document opf) {
        List<String> ids = new ArrayList<String>();
        NodeList spines = opf.getElementsByTagNameNS("*", "spine");
        if (spines.getLength() == 0) return ids;
        NodeList refs = ((Element) spines.item(0)).getElementsByTagNameNS("*", "itemref");
        for (int i = 0; i < refs.getLength(); i++) {
            Element e = (Element) refs.item(i);
            String idref = e.getAttribute("idref");
            if (idref != null && idref.length() > 0) ids.add(idref);
        }
        return ids;
    }

    private static String spineToc(Document opf) {
        NodeList spines = opf.getElementsByTagNameNS("*", "spine");
        if (spines.getLength() == 0) return "";
        return ((Element) spines.item(0)).getAttribute("toc");
    }

    /* ---------------- 目录 ---------------- */

    private static final Pattern NAV_BLOCK =
            Pattern.compile("(?is)<nav\\b([^>]*)>(.*?)</nav\\s*>");
    private static final Pattern NAV_LINK =
            Pattern.compile("(?is)<a\\b([^>]*)>(.*?)</a\\s*>");

    private static Map<String, String> parseNavToc(String html, String navPath) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        Matcher m = NAV_BLOCK.matcher(html);
        String body = null, firstBody = null;
        while (m.find()) {
            String attrs = m.group(1) == null ? "" : m.group(1).toLowerCase();
            if (firstBody == null) firstBody = m.group(2);
            if (attrs.indexOf("toc") >= 0 || attrs.indexOf("doc-toc") >= 0) {
                body = m.group(2);
                break;
            }
        }
        if (body == null) body = firstBody;
        if (body == null) return out;
        Matcher a = NAV_LINK.matcher(body);
        while (a.find()) {
            String attrs = a.group(1) == null ? "" : a.group(1);
            String href = attr(attrs, "href");
            String path = resolve(navPath, href == null ? null : entities(href));
            if (path == null) continue;
            String label = collapse(entities(stripTags(a.group(2))));
            if (label.length() == 0) continue;
            if (!out.containsKey(path)) out.put(path, label);
        }
        return out;
    }

    private static final Pattern NCX_ANY =
            Pattern.compile("(?is)<navLabel\\b[^>]*>\\s*<text\\b[^>]*>(.*?)</text\\s*>"
                    + "|<content\\b[^>]*\\bsrc\\s*=\\s*[\"']([^\"']+)[\"']");

    private static Map<String, String> parseNcxToc(String xml, String ncxPath) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        Matcher m = NCX_ANY.matcher(xml);
        String pending = null;
        while (m.find()) {
            if (m.group(1) != null) {
                pending = collapse(entities(stripTags(m.group(1))));
            } else if (m.group(2) != null) {
                String path = resolve(ncxPath, entities(m.group(2)));
                if (path != null && pending != null && pending.length() > 0
                        && !out.containsKey(path)) {
                    out.put(path, pending);
                }
                pending = null;
            }
        }
        return out;
    }

    private static String attr(String attrs, String name) {
        Matcher m = Pattern.compile("(?is)\\b" + name + "\\s*=\\s*([\"'])(.*?)\\1").matcher(attrs);
        return m.find() ? m.group(2) : null;
    }

    /* ---------------- 正文 ---------------- */

    private static final Pattern HEADING =
            Pattern.compile("(?is)<h([1-3])\\b[^>]*>(.*?)</h\\1\\s*>");

    private static String firstHeading(String html) {
        Matcher m = HEADING.matcher(html);
        while (m.find()) {
            String t = collapse(entities(stripTags(m.group(2))));
            if (t.length() > 0) return t;
        }
        return null;
    }

    private static String htmlToText(String html) {
        String s = html;
        s = s.replaceAll("(?is)<!--.*?-->", " ");
        s = dropElement(s, "head");
        s = dropElement(s, "script");
        s = dropElement(s, "style");
        s = dropElement(s, "svg");
        s = dropElement(s, "nav");          // 导航目录不算正文
        s = dropElement(s, "figcaption");   // 图注不要
        s = dropElement(s, "audio");
        s = dropElement(s, "video");
        s = s.replaceAll("(?is)<(br|hr)\\b[^>]*>", "\n");
        s = s.replaceAll("(?is)</?(p|div|h[1-6]|li|ul|ol|dl|dt|dd|blockquote|tr|td|th"
                + "|section|article|header|footer|aside|pre|table|figure|main)\\b[^>]*>", "\n");
        s = s.replaceAll("(?s)<[^>]*>", " ");
        s = entities(s);
        return collapse(s);
    }

    // 反复摘掉最内层,处理嵌套同名标签。
    private static String dropElement(String s, String tag) {
        Pattern p = Pattern.compile("(?is)<" + tag + "\\b[^>]*>.*?</" + tag + "\\s*>");
        while (true) {
            Matcher m = p.matcher(s);
            if (!m.find()) return s;
            s = m.replaceAll(" ");
        }
    }

    private static String stripTags(String s) {
        return s.replaceAll("(?s)<[^>]*>", " ");
    }

    private static String collapse(String s) {
        if (s == null) return "";
        String t = s.replace('\u00A0', ' ');
        t = t.replaceAll("[ \\t\\u000B\\f\\r]+", " ");
        t = t.replaceAll(" *\\n *", "\n");
        t = t.replaceAll("\\n{3,}", "\n\n");
        t = t.replaceAll("[ ]{2,}", " ");
        return t.trim();
    }

    private static final Map<String, String> ENTITIES = new HashMap<String, String>();
    static {
        ENTITIES.put("amp", "&"); ENTITIES.put("lt", "<"); ENTITIES.put("gt", ">");
        ENTITIES.put("quot", "\""); ENTITIES.put("apos", "'"); ENTITIES.put("nbsp", " ");
        ENTITIES.put("mdash", "\u2014"); ENTITIES.put("ndash", "\u2013");
        ENTITIES.put("hellip", "\u2026"); ENTITIES.put("middot", "\u00B7");
        ENTITIES.put("bull", "\u2022"); ENTITIES.put("copy", "\u00A9");
        ENTITIES.put("reg", "\u00AE"); ENTITIES.put("trade", "\u2122");
        ENTITIES.put("lsquo", "\u2018"); ENTITIES.put("rsquo", "\u2019");
        ENTITIES.put("ldquo", "\u201C"); ENTITIES.put("rdquo", "\u201D");
        ENTITIES.put("laquo", "\u00AB"); ENTITIES.put("raquo", "\u00BB");
        ENTITIES.put("times", "\u00D7"); ENTITIES.put("divide", "\u00F7");
        ENTITIES.put("deg", "\u00B0"); ENTITIES.put("plusmn", "\u00B1");
        ENTITIES.put("frac12", "\u00BD"); ENTITIES.put("frac14", "\u00BC");
        ENTITIES.put("frac34", "\u00BE"); ENTITIES.put("sect", "\u00A7");
        ENTITIES.put("para", "\u00B6"); ENTITIES.put("dagger", "\u2020");
        ENTITIES.put("eacute", "\u00E9"); ENTITIES.put("egrave", "\u00E8");
        ENTITIES.put("agrave", "\u00E0"); ENTITIES.put("ccedil", "\u00E7");
        ENTITIES.put("uuml", "\u00FC"); ENTITIES.put("ouml", "\u00F6");
        ENTITIES.put("auml", "\u00E4"); ENTITIES.put("szlig", "\u00DF");
    }

    private static final Pattern ENTITY =
            Pattern.compile("&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});");

    private static String entities(String s) {
        Matcher m = ENTITY.matcher(s);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            String body = m.group(1);
            String rep = m.group(0);
            try {
                if (body.charAt(0) == '#') {
                    int cp = body.length() > 1 && (body.charAt(1) == 'x' || body.charAt(1) == 'X')
                            ? Integer.parseInt(body.substring(2), 16)
                            : Integer.parseInt(body.substring(1));
                    if (cp > 0 && cp <= 0x10FFFF) rep = new String(Character.toChars(cp));
                } else {
                    String hit = ENTITIES.get(body.toLowerCase());
                    if (hit != null) rep = hit;
                }
            } catch (Exception ignored) { }
            m.appendReplacement(sb, Matcher.quoteReplacement(rep));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    /* ---------------- 合章 ---------------- */

    private static void mergeShort(List<Chapter> list) {
        while (list.size() > 1) {
            int at = -1;
            for (int i = 0; i < list.size(); i++) {
                if (wordCount(list.get(i).text) < MIN_CHAPTER_WORDS) { at = i; break; }
            }
            if (at < 0) return;
            if (at + 1 < list.size()) {
                // 短章并进下一章,标题沿用短章自己的(它就是合并后的「前一章」)。
                Chapter cur = list.get(at);
                Chapter next = list.get(at + 1);
                list.set(at, new Chapter(cur.title, join(cur.text, next.text)));
                list.remove(at + 1);
            } else {
                // 最后一章太短:并进上一章,标题保留上一章。
                Chapter prev = list.get(at - 1);
                Chapter cur = list.get(at);
                list.set(at - 1, new Chapter(prev.title, join(prev.text, cur.text)));
                list.remove(at);
            }
        }
    }

    private static String join(String a, String b) {
        if (a == null || a.length() == 0) return b == null ? "" : b;
        if (b == null || b.length() == 0) return a;
        return a + "\n\n" + b;
    }

    /** 英文按词、汉字按字。 */
    static int wordCount(String s) {
        if (s == null) return 0;
        int n = 0, i = 0, len = s.length();
        while (i < len) {
            char c = s.charAt(i);
            if (isHan(c)) { n++; i++; continue; }
            if (Character.isLetterOrDigit(c)) {
                while (i < len) {
                    char d = s.charAt(i);
                    if (isHan(d) || !Character.isLetterOrDigit(d)) break;
                    i++;
                }
                n++;
                continue;
            }
            i++;
        }
        return n;
    }

    private static boolean isHan(char c) {
        return (c >= 0x4E00 && c <= 0x9FFF) || (c >= 0x3400 && c <= 0x4DBF)
                || (c >= 0xF900 && c <= 0xFAFF);
    }
}
