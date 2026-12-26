/** Linux VFS operations rooted in an opened directory, without following links.
 * Requires procfs. Paths above the configured root must be trusted, and the
 * root and opened directories must not be moved outside the root by a local
 * user while an operation is in progress. Bind mounts are not isolated.
 */
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import type { FileHandle } from 'node:fs/promises';

type Hook = () => Promise<void>;
const DIR_FLAGS = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
const proc = (fd: number, part?: string) => `/proc/self/fd/${fd}` + (part ? `/${part}` : '');

export class SecureVfs {
  private root: FileHandle | null = null;
  constructor(private rootPath: string, private afterParent?: Hook) {}
  async init() {
    if (process.platform !== 'linux') throw new Error('Secure VFS requires Linux and procfs');
    await fs.mkdir(this.rootPath, { recursive: true });
    this.root = await fs.open(this.rootPath, DIR_FLAGS);
    // Fail closed if descriptor-relative paths do not work.
    const st = await fs.stat(proc(this.root.fd));
    if (!st.isDirectory()) throw new Error('Secure VFS procfs check failed');
  }
  private parts(vfsPath: string) {
    if (typeof vfsPath !== 'string' || !vfsPath.startsWith('/') || vfsPath.includes('\0')) throw new Error('Invalid VFS path');
    const parts = vfsPath.split('/').filter(Boolean);
    if (parts.some(x => x === '.' || x === '..')) throw new Error('Invalid VFS path');
    return parts;
  }
  private async directory(parts: string[], create = false): Promise<FileHandle> {
    if (!this.root) throw new Error('Secure VFS not initialized');
    let dir = await fs.open(proc(this.root.fd), constants.O_RDONLY | constants.O_DIRECTORY);
    try {
      for (const part of parts) {
        if (create) {
          try { await fs.mkdir(proc(dir.fd, part)); }
          catch (e: any) { if (e.code !== 'EEXIST') throw e; }
        }
        const next = await fs.open(proc(dir.fd, part), DIR_FLAGS);
        await dir.close(); dir = next;
      }
      return dir;
    } catch (e) { await dir.close(); throw e; }
  }
  private async parent(vfsPath: string, create = false) {
    const parts = this.parts(vfsPath);
    if (!parts.length) throw new Error('Cannot modify VFS root');
    const name = parts.pop()!;
    const dir = await this.directory(parts, create);
    try { if (this.afterParent) await this.afterParent(); }
    catch (e) { await dir.close(); throw e; }
    return { dir, name };
  }
  async mkdir(vfsPath: string) {
    const dir = await this.directory(this.parts(vfsPath), true);
    await dir.close();
  }
  async write(vfsPath: string, content: string | Buffer) {
    const { dir, name } = await this.parent(vfsPath, true);
    let file: FileHandle | undefined;
    try {
      file = await fs.open(proc(dir.fd, name), constants.O_WRONLY | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1) throw new Error('Refusing non-regular or multiply-linked file');
      await file.truncate(0);
      await file.writeFile(content);
    } finally { await file?.close(); await dir.close(); }
  }
  async read(vfsPath: string): Promise<Buffer> {
    const { dir, name } = await this.parent(vfsPath);
    let file: FileHandle | undefined;
    try {
      file = await fs.open(proc(dir.fd, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 2 * 1024 * 1024) throw new Error('Refusing unsafe or oversized file');
      return await file.readFile();
    } finally { await file?.close(); await dir.close(); }
  }
  async list(vfsPath: string) {
    const dir = await this.directory(this.parts(vfsPath));
    try { return await fs.readdir(proc(dir.fd), { withFileTypes: true }); }
    finally { await dir.close(); }
  }
  async kind(vfsPath: string): Promise<'directory' | 'file'> {
    if (this.parts(vfsPath).length === 0) return 'directory';
    const {dir, name} = await this.parent(vfsPath);
    try {
      const stat = await fs.lstat(proc(dir.fd, name));
      if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))) throw new Error('Unsafe entry');
      return stat.isDirectory() ? 'directory' : 'file';
    } finally { await dir.close(); }
  }
  async remove(vfsPath: string) {
    // Recursive directory deletion is intentionally disabled until it can be
    // implemented without traversing mutable paths. Empty directories work.
    const {dir, name} = await this.parent(vfsPath);
    try {
      const stat = await fs.lstat(proc(dir.fd, name));
      if (stat.isSymbolicLink() || (stat.isFile() && stat.nlink !== 1)) throw new Error('Unsafe entry');
      if (stat.isDirectory()) await fs.rmdir(proc(dir.fd, name));
      else if (stat.isFile()) await fs.unlink(proc(dir.fd, name));
      else throw new Error('Unsafe entry');
    } finally { await dir.close(); }
  }
}
