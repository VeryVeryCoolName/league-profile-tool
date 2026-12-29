import {Injectable} from '@angular/core';

export interface RequestOptions {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  rejectUnauthorized?: boolean;
  timeoutMs?: number;
}

export interface LcuEventConnectionOptions {
  url: string;
  authorization?: string;
}

export interface LcuEventBridgeState {
  connected: boolean;
  connecting: boolean;
  message: string;
}

export interface ClientInstallInfo {
  path: string;
  label: string;
  running: boolean;
  active: boolean;
}

export interface LeagueProfileToolBridge {
  request(options: RequestOptions): Promise<string>;
  findLockfile(targetPaths: string[]): Promise<string>;
  readLockfile(targetPath: string): Promise<string>;
  readConfiguredClientPath(): Promise<string>;
  listClientPaths(): Promise<ClientInstallInfo[]>;
  setClientPath(clientPath: string): Promise<string>;
  chooseClientPath(): Promise<string>;
  writeClipboard(text: string): Promise<void>;
  joinPath(...parts: string[]): string;
  dirname(targetPath: string): string;
  openExternal(targetUrl: string): Promise<void>;
  connectLcuEvents(
    options: LcuEventConnectionOptions,
    onEvent: (event: unknown) => void,
    onState: (state: LcuEventBridgeState) => void
  ): Promise<void>;
  disconnectLcuEvents(): Promise<void>;
}

const REMOTE_CALL_PREFIX = /^Error invoking remote method '[^']*': /;

export function withoutRemoteCallPrefix(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(message.replace(REMOTE_CALL_PREFIX, ''));
}

export function plainBridgeError(error: unknown): Error {
  const {message} = withoutRemoteCallPrefix(error);
  return new Error(message.replace(/^\w*Error: /, ''));
}

declare global {
  interface Window {
    leagueProfileTool?: LeagueProfileToolBridge;
  }
}

@Injectable({
  providedIn: 'root'
})
export class ElectronService {
  private readonly bridge = window.leagueProfileTool;

  public readonly shell = this.bridge ? {
    openExternal: (targetUrl: string) => this.bridge.openExternal(targetUrl)
  } : null;

  public get isElectron(): boolean {
    return this.bridge !== undefined;
  }

  public request(options: RequestOptions): Promise<string> {
    if (!this.bridge) return Promise.reject(new Error('Electron bridge is unavailable.'));
    return this.bridge.request(options).catch(error => {
      throw withoutRemoteCallPrefix(error);
    });
  }

  public findLockfile(targetPaths: string[]): Promise<string> {
    return this.bridge ? this.bridge.findLockfile(targetPaths) : Promise.resolve('');
  }

  public readLockfile(targetPath: string): Promise<string> {
    if (!this.bridge) return Promise.reject(new Error('Electron bridge is unavailable.'));
    return this.bridge.readLockfile(targetPath);
  }

  public readConfiguredClientPath(): Promise<string> {
    return this.bridge ? this.bridge.readConfiguredClientPath() : Promise.resolve('');
  }

  public listClientPaths(): Promise<ClientInstallInfo[]> {
    return this.bridge ? this.bridge.listClientPaths() : Promise.resolve([]);
  }

  public setClientPath(clientPath: string): Promise<string> {
    if (!this.bridge) return Promise.reject(new Error('Electron bridge is unavailable.'));
    return this.withPlainErrors(this.bridge.setClientPath(clientPath));
  }

  public chooseClientPath(): Promise<string> {
    return this.bridge ? this.withPlainErrors(this.bridge.chooseClientPath()) : Promise.resolve('');
  }

  public writeClipboard(text: string): Promise<void> {
    if (this.bridge) return this.bridge.writeClipboard(text);
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    return Promise.reject(new Error('Clipboard access is unavailable.'));
  }

  public joinPath(...parts: string[]): string {
    return this.bridge ? this.bridge.joinPath(...parts) : parts.join('/');
  }

  public dirname(targetPath: string): string {
    return this.bridge ? this.bridge.dirname(targetPath) : '';
  }

  public connectLcuEvents(
    options: LcuEventConnectionOptions,
    onEvent: (event: unknown) => void,
    onState: (state: LcuEventBridgeState) => void
  ): Promise<void> {
    if (!this.bridge) return Promise.reject(new Error('Electron bridge is unavailable.'));
    return this.bridge.connectLcuEvents(options, onEvent, onState);
  }

  public disconnectLcuEvents(): Promise<void> {
    return this.bridge ? this.bridge.disconnectLcuEvents() : Promise.resolve();
  }

  private withPlainErrors<T>(result: Promise<T>): Promise<T> {
    return result.catch(error => {
      throw plainBridgeError(error);
    });
  }
}
