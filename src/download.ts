export function downloadBlob(blob: Blob, filename: string) {
  const msNavigator = window.navigator as Navigator & {
    msSaveOrOpenBlob?: (blob: Blob, filename: string) => boolean;
  };
  if (typeof msNavigator.msSaveOrOpenBlob === "function") {
    msNavigator.msSaveOrOpenBlob(blob, filename);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
