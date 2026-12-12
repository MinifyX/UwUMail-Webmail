/** Hands `url` to the browser as a download named `filename` (empty: the server's or the URL's name). */
export function offerDownload(url: string, filename: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
}
