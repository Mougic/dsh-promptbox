// bookmarks.ts — 浏览器收藏夹 HTML 解析（v3.2，纯函数）
// 支持 Chrome / Edge / Firefox 导出的 Netscape Bookmark 格式：
//   <DT><H3 ...>文件夹</H3> <DL><p> ... </DL>，<DT><A HREF="...">标题</A>
// 一次性导入，不双向同步；只保留 http/https 链接；超 5 级文件夹合并平铺不丢链接。
import { MAX_CATEGORY_DEPTH, normalizeCategoryUrl } from "./categories.ts";

export interface ParsedBookmark {
  title: string;
  url: string;
  /** 文件夹路径（根→叶），已截断到 MAX_CATEGORY_DEPTH 级；空数组 = 收藏夹根层 */
  folderPath: string[];
}

export interface ParsedBookmarks {
  /** 去重后（文件内按网址）的链接 */
  links: ParsedBookmark[];
  /** 文件夹路径集合（截断后），每条为根→叶路径 */
  folders: string[][];
  /** 文件内重复网址跳过数 */
  duplicateInFile: number;
  /** 非 http/https（javascript:/place:/about: 等）跳过数 */
  skippedInvalid: number;
}

function decodeEntities(text: string): string {
  return String(text || "")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => {
      const code = parseInt(n, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/gi, "&");
}

function cleanText(raw: string): string {
  return decodeEntities(String(raw || "").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

const TOKEN_RE =
  /<DL\b[^>]*>|<\/DL\s*>|<H3\b[^>]*>([\s\S]*?)<\/H3\s*>|<A\b[^>]*?\bHREF\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/A\s*>/gi;

/** 解析收藏夹 HTML；非法/空输入返回空结果，不抛错 */
export function parseBookmarksHtml(html: string): ParsedBookmarks {
  const links: ParsedBookmark[] = [];
  const folderKeys = new Set<string>();
  const folders: string[][] = [];
  const seenUrls = new Set<string>();
  let duplicateInFile = 0;
  let skippedInvalid = 0;

  // 栈元素：文件夹名，或 null（根容器 DL）
  const stack: Array<string | null> = [];
  let pendingFolder: string | null = null;

  const currentPath = (): string[] =>
    stack.filter((x): x is string => Boolean(x)).slice(0, MAX_CATEGORY_DEPTH);

  const noteFolder = (path: string[]) => {
    for (let i = 1; i <= path.length; i++) {
      const prefix = path.slice(0, i);
      const key = prefix.join("\u0001");
      if (!folderKeys.has(key)) {
        folderKeys.add(key);
        folders.push(prefix);
      }
    }
  };

  for (const m of String(html || "").matchAll(TOKEN_RE)) {
    const token = m[0];
    if (/^<DL/i.test(token)) {
      stack.push(pendingFolder);
      if (pendingFolder) noteFolder(currentPath());
      pendingFolder = null;
    } else if (/^<\/DL/i.test(token)) {
      stack.pop();
      pendingFolder = null;
    } else if (/^<H3/i.test(token)) {
      pendingFolder = cleanText(m[1] || "") || "未命名文件夹";
    } else {
      // <A HREF=...>
      const href = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "").trim();
      const url = normalizeCategoryUrl(href);
      if (!url) {
        skippedInvalid++;
        continue;
      }
      if (seenUrls.has(url)) {
        duplicateInFile++;
        continue;
      }
      seenUrls.add(url);
      const folderPath = currentPath();
      noteFolder(folderPath);
      links.push({ title: cleanText(m[5] || "") || url, url, folderPath });
    }
  }
  return { links, folders, duplicateInFile, skippedInvalid };
}

export interface BookmarkImportPlan {
  /** 将新建的文件夹数（按路径计，已存在同路径文件夹不重复建） */
  folderCount: number;
  /** 将导入的链接数（扣除与现有链接重复） */
  linkCount: number;
  /** 跳过数：文件内重复 + 与现有重复 + 非 http/https */
  skippedCount: number;
  duplicateCount: number;
  invalidCount: number;
}

/**
 * 导入前预览计数：existingUrls = 库里已有链接网址集合；
 * existingFolderPaths = 已有收藏夹文件夹路径（"\u0001" 连接）集合。
 */
export function planBookmarkImport(
  parsed: ParsedBookmarks,
  existingUrls: Set<string>,
  existingFolderPaths: Set<string> = new Set(),
): BookmarkImportPlan {
  let linkCount = 0;
  let duplicateCount = parsed.duplicateInFile;
  for (const link of parsed.links) {
    if (existingUrls.has(link.url)) duplicateCount++;
    else linkCount++;
  }
  const folderCount = parsed.folders.filter((p) => !existingFolderPaths.has(p.join("\u0001"))).length;
  return {
    folderCount,
    linkCount,
    skippedCount: duplicateCount + parsed.skippedInvalid,
    duplicateCount,
    invalidCount: parsed.skippedInvalid,
  };
}

/** 链接域名小字（www. 前缀去掉）；非法返回空串 */
export function linkDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}
