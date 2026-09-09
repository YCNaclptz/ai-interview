/**
 * 把結果頁的回饋匯出成 Word 或 PDF。
 *
 * 匯出完全在瀏覽器端進行，結果資料不會離開目前的工作階段，符合本專案
 * BYOK 與隱私邊界設計。Word 用 `docx` 產生 `.docx` 並直接下載；PDF 則用
 * `jspdf` 在瀏覽器端直接產生，並內嵌一份預先子集化的繁體中文字型
 * （`/fonts/lxgw-big5.ttf`），因此不依賴瀏覽器列印，也能完整呈現繁體中文。
 */

import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
} from "docx";
import { jsPDF } from "jspdf";
import type {
  InterviewQuestionReview,
  InterviewTurn,
} from "@/app/interview/types";

/** 匯出所需的結果資料；與結果頁的 `result`、`turns` 等 state 對應。 */
export interface ExportResultData {
  /** 本次練習使用的職缺描述。 */
  jobDescription: string;
  /** 本次練習承諾的總題數。 */
  totalQuestions: number;
  /** 整體分數，0–100。 */
  score: number;
  /** 對整體表現的摘要。 */
  summary: string;
  /** 已展現的優勢清單。 */
  strengths: string[];
  /** 下一次可採取的改善清單。 */
  suggestions: string[];
  /** 已完成問答，順序即面試順序。 */
  turns: InterviewTurn[];
  /** 與 `turns` 依索引對應的逐題回饋。 */
  questionReviews: InterviewQuestionReview[];
}

/** 中文字型名稱；Word 讀取端若無此字型會自行 fallback。 */
const CJK_FONT = "Microsoft JhengHei";

/** PDF 內嵌字型的 VFS 檔名與樣式名稱。 */
const PDF_FONT_FILE = "lxgw-big5.ttf";
const PDF_FONT_NAME = "lxgw";
/** PDF 內嵌字型的靜態路徑（`public/fonts/` 下的預先子集化字型）。 */
const PDF_FONT_URL = "/fonts/lxgw-big5.ttf";

/** 已載入的 PDF 字型（base64），避免每次匯出都重新下載 8MB 字型。 */
let pdfFontBase64: string | null = null;

/**
 * 取得 PDF 內嵌字型的 base64，只下載一次並快取。
 *
 * 字型是預先以 Big5 常用字集子集化的 TrueType，`jspdf` 可解析並在輸出時
 * 再次子集化，因此最終 PDF 遠小於原始字型檔。
 */
async function getPdfFontBase64(): Promise<string> {
  if (pdfFontBase64) return pdfFontBase64;

  const response = await fetch(PDF_FONT_URL);
  if (!response.ok) {
    throw new Error(`無法載入中文字型（HTTP ${response.status}）`);
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  pdfFontBase64 = btoa(binary);
  return pdfFontBase64;
}

/** 以本地日期產生檔名用的 `YYYY-MM-DD` 字串。 */
function dateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 觸發瀏覽器下載一個 Blob，並在完成後釋放物件 URL。 */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** 建立 Word 文件，內容與結果頁的版面順序一致。 */
function buildDocx(data: ExportResultData): Document {
  const children: Paragraph[] = [];

  children.push(
    new Paragraph({
      text: "面談室 AI 面試模擬器 — 面試回饋",
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
    }),
    new Paragraph({
      text: `匯出日期：${dateStamp(new Date())}`,
      alignment: AlignmentType.CENTER,
    }),
  );

  children.push(
    new Paragraph({ text: "職缺描述", heading: HeadingLevel.HEADING_1 }),
    new Paragraph(data.jobDescription),
  );

  children.push(
    new Paragraph({ text: "本次表現", heading: HeadingLevel.HEADING_1 }),
    new Paragraph(`總分：${data.score} / 100`),
    new Paragraph({ text: "整體摘要", heading: HeadingLevel.HEADING_2 }),
    new Paragraph(data.summary),
  );

  children.push(
    new Paragraph({ text: "逐題回答指導", heading: HeadingLevel.HEADING_1 }),
  );
  data.turns.forEach((turn, index) => {
    const review = data.questionReviews[index];
    children.push(
      new Paragraph({
        text: `第 ${index + 1} 題`,
        heading: HeadingLevel.HEADING_2,
      }),
      new Paragraph(`問題：${turn.question}`),
      new Paragraph(`你的回答：${turn.answer}`),
      new Paragraph("建議回答架構："),
    );
    review.approach.forEach((step) =>
      children.push(new Paragraph({ text: step, bullet: { level: 0 } })),
    );
    children.push(new Paragraph(`參考回答：${review.exampleAnswer}`));
  });

  children.push(
    new Paragraph({ text: "做得好的地方", heading: HeadingLevel.HEADING_1 }),
  );
  data.strengths.forEach((strength) =>
    children.push(new Paragraph({ text: strength, bullet: { level: 0 } })),
  );

  children.push(
    new Paragraph({ text: "下一次可以更好", heading: HeadingLevel.HEADING_1 }),
  );
  data.suggestions.forEach((suggestion) =>
    children.push(new Paragraph({ text: suggestion, bullet: { level: 0 } })),
  );

  return new Document({
    styles: {
      default: {
        document: {
          run: {
            font: { ascii: CJK_FONT, eastAsia: CJK_FONT, hAnsi: CJK_FONT },
            size: 24,
          },
        },
      },
    },
    sections: [{ children }],
  });
}

/**
 * 把結果資料排版到一份 A4 PDF。
 *
 * `jspdf` 不會自動換行或換頁，因此這裡以游標 `y` 逐行排版，並在接近頁尾時
 * 自動開新頁。所有內容都是純文字，不依賴任何樣式或列印能力。
 */
function buildPdf(data: ExportResultData): jsPDF {
  const doc = new jsPDF({ unit: "pt", format: "a4" });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const bottomMargin = 48;
  const contentWidth = pageWidth - margin * 2;

  const lineHeight = 16;
  const paraGap = 8;

  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - bottomMargin) {
      doc.addPage();
      y = margin;
    }
  };

  const setFont = (style: "normal" | "bold", size: number) => {
    doc.setFont(PDF_FONT_NAME, style);
    doc.setFontSize(size);
  };

  const heading = (text: string, size: number, gap: number) => {
    setFont("bold", size);
    ensureSpace(size + gap);
    doc.text(text, margin, y);
    y += size + gap;
  };

  const paragraph = (text: string, size = 11) => {
    setFont("normal", size);
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight);
      doc.text(line, margin, y);
      y += lineHeight;
    }
    y += paraGap;
  };

  const bullet = (text: string) => {
    setFont("normal", 11);
    const lines = doc.splitTextToSize(text, contentWidth - 14) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight);
      doc.text("•", margin, y);
      doc.text(line, margin + 14, y);
      y += lineHeight;
    }
    y += paraGap;
  };

  // 標題與日期
  setFont("bold", 18);
  doc.text("面談室 AI 面試模擬器 — 面試回饋", pageWidth / 2, margin, {
    align: "center",
  });
  y += 28;
  setFont("normal", 10);
  doc.text(`匯出日期：${dateStamp(new Date())}`, pageWidth / 2, y, {
    align: "center",
  });
  y += paraGap + 6;

  // 職缺描述
  heading("職缺描述", 14, 6);
  paragraph(data.jobDescription);

  // 本次表現
  heading("本次表現", 14, 6);
  setFont("bold", 13);
  doc.text(`總分：${data.score} / 100`, margin, y);
  y += lineHeight + paraGap;
  heading("整體摘要", 12, 6);
  paragraph(data.summary);

  // 逐題回答指導
  heading("逐題回答指導", 14, 6);
  data.turns.forEach((turn, index) => {
    const review = data.questionReviews[index];
    heading(`第 ${index + 1} 題`, 12, 5);
    setFont("bold", 11);
    doc.text("問題：", margin, y);
    doc.setFont(PDF_FONT_NAME, "normal");
    doc.setFontSize(11);
    const questionLines = doc.splitTextToSize(
      turn.question,
      contentWidth - 40,
    ) as string[];
    for (const line of questionLines) {
      ensureSpace(lineHeight);
      doc.text(line, margin + 40, y);
      y += lineHeight;
    }

    setFont("bold", 11);
    doc.text("你的回答：", margin, y);
    doc.setFont(PDF_FONT_NAME, "normal");
    doc.setFontSize(11);
    const answerLines = doc.splitTextToSize(
      turn.answer,
      contentWidth - 64,
    ) as string[];
    for (const line of answerLines) {
      ensureSpace(lineHeight);
      doc.text(line, margin + 64, y);
      y += lineHeight;
    }

    setFont("bold", 11);
    doc.text("建議回答架構：", margin, y);
    y += lineHeight;
    review.approach.forEach((step) => bullet(step));

    setFont("bold", 11);
    doc.text("參考回答：", margin, y);
    doc.setFont(PDF_FONT_NAME, "normal");
    doc.setFontSize(11);
    const referenceLines = doc.splitTextToSize(
      review.exampleAnswer,
      contentWidth - 58,
    ) as string[];
    for (const line of referenceLines) {
      ensureSpace(lineHeight);
      doc.text(line, margin + 58, y);
      y += lineHeight;
    }
    y += paraGap;
  });

  // 做得好的地方
  heading("做得好的地方", 14, 6);
  data.strengths.forEach((strength) => bullet(strength));

  // 下一次可以更好
  heading("下一次可以更好", 14, 6);
  data.suggestions.forEach((suggestion) => bullet(suggestion));

  return doc;
}

/**
 * 把結果匯出成 Word（`.docx`）並直接下載。
 *
 * 檔案名稱含本地日期，例如 `面試回饋-2026-09-09.docx`。
 */
export async function exportResultAsDocx(data: ExportResultData): Promise<void> {
  const blob = await Packer.toBlob(buildDocx(data));
  downloadBlob(blob, `面試回饋-${dateStamp(new Date())}.docx`);
}

/**
 * 把結果匯出成 PDF 並直接下載。
 *
 * 以 `jspdf` 在瀏覽器端直接產生 PDF，並內嵌預先子集化的繁體中文字型，
 * 因此不依賴瀏覽器列印，也能完整呈現繁體中文。字型只下載一次並快取。
 *
 * 檔案名稱含本地日期，例如 `面試回饋-2026-09-09.pdf`。
 */
export async function exportResultAsPdf(data: ExportResultData): Promise<void> {
  const fontBase64 = await getPdfFontBase64();

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.addFileToVFS(PDF_FONT_FILE, fontBase64);
  doc.addFont(PDF_FONT_FILE, PDF_FONT_NAME, "normal");
  doc.addFont(PDF_FONT_FILE, PDF_FONT_NAME, "bold");

  buildPdf(data);

  doc.save(`面試回饋-${dateStamp(new Date())}.pdf`);
}
