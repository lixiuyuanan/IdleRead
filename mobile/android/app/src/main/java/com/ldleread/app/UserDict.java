package com.ldleread.app;

import java.io.File;
import java.util.Collections;
import java.util.List;

/**
 * 用户词典的最小读取接口。实现只依赖 java.io / java.util / java.util.zip，
 * 不引用任何 Android API，方便桌面单测。
 */
public interface UserDict {

    /** 打开词典。失败时抛出带可读说明的异常。实现不读取同名的 .mdd 资源文件。 */
    void open(File file) throws Exception;

    /** 查词；未收录返回 null。任何异常都不得向调用方抛出。 */
    String lookup(String word);

    /** 词典标题（来自文件头 / .ifo）。 */
    String title();

    /** 词条数。 */
    long entries();

    /** 关闭底层文件；重复调用安全。 */
    void close();

    /** 前 limit 个词头，供调试或索引使用；默认空列表。 */
    default List<String> headwords(int limit) {
        return Collections.emptyList();
    }
}
