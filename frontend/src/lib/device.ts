// device.ts: printing and clipboard, which need native code inside the Android
// app (see AstraDevicePlugin.java) and plain browser calls everywhere else.
import { Capacitor, registerPlugin } from "@capacitor/core";

interface AstraDevicePlugin {
  print(options: { html: string; title: string }): Promise<void>;
  readClipboard(): Promise<{ text: string }>;
}

const AstraDevice = registerPlugin<AstraDevicePlugin>("AstraDevice");

/** Print a finished HTML document, or save it as a PDF from the same dialog.
 *  Returns false when the browser blocked the new window. */
export function printHtml(html: string, title: string): boolean {
  if (Capacitor.isNativePlatform()) {
    AstraDevice.print({ html, title }).catch((e) => console.error("print failed", e));
    return true;
  }
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  w.focus();
  // Give the new document a tick to layout before the dialog opens.
  w.setTimeout(() => w.print(), 300);
  return true;
}

export async function clipboardText(): Promise<string> {
  if (Capacitor.isNativePlatform()) return (await AstraDevice.readClipboard()).text;
  return navigator.clipboard.readText();
}
