import type { Webxdc } from "@webxdc/types";
import type { ChatPayload } from "./app";

declare global {
  interface Window {
    webxdc: Webxdc<ChatPayload>;
    __feudalTactics?: Record<string, unknown>;
  }
}

export {};
