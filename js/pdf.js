const PDFJS_VERSION = "6.5.438";
const PDFJS_BASE = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}`;

let pdfjsLib = null;

async function loadPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsLib = await import(`${PDFJS_BASE}/build/pdf.min.mjs`);
  pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}/build/pdf.worker.min.mjs`;
  return pdfjsLib;
}

function joinPageItems(items) {
  const lines = [];
  let current = [];
  let lastY = null;
  for (const item of items) {
    if (!item?.str) continue;
    const y = item.transform?.[5];
    if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) {
      if (current.length) lines.push(current.join(" ").replace(/\s+/g, " ").trim());
      current = [];
    }
    current.push(item.str);
    if (y !== undefined) lastY = y;
  }
  if (current.length) lines.push(current.join(" ").replace(/\s+/g, " ").trim());
  return lines.filter(Boolean).join("\n");
}

export async function extractPdfText(file) {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({
    data,
    cMapUrl: `${PDFJS_BASE}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS_BASE}/standard_fonts/`,
  }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    pages.push(joinPageItems(content.items));
  }
  return pages.filter(Boolean).join("\n\n").trim();
}
