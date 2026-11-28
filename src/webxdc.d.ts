interface WebxdcUpdate {
  payload?: unknown;
  info?: string;
  href?: string;
  summary?: string;
  notify?: string;
}

interface WebxdcApi {
  selfAddr: string;
  selfName: string;
  setUpdateListener(
    listener: (update: WebxdcUpdate, serial: number) => void,
    serial?: number,
  ): void;
  sendUpdate(update: WebxdcUpdate, description: string): void;
}

interface Window {
  webxdc?: WebxdcApi;
}

interface Window {
  __feudalTactics?: Record<string, unknown>;
}
