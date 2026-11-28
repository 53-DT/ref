declare module '@marsaud/smb2' {
  import { Readable } from 'node:stream';

  export interface Smb2Options {
    share: string;
    domain?: string;
    username?: string;
    password?: string;
    port?: number;
    autoCloseTimeout?: number;
    packetConcurrency?: number;
  }

  export interface Smb2ReadOptions {
    start?: number;
    end?: number;
  }

  export default class SMB2 {
    constructor(options: Smb2Options);
    readdir(
      path: string,
      options?: { stats?: boolean },
      callback?: (err: Error | null, files?: string[]) => void
    ): Promise<string[]>;
    exists(path: string): Promise<boolean>;
    stat(path: string): Promise<{ size: number; isDirectory: () => boolean; mtime?: Date }>;
    createReadStream(path: string, options?: Smb2ReadOptions): Promise<Readable>;
    close(): void;
  }
}
