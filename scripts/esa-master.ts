/**
 * Getting a Hubble or Webb master that matches what ESA lists for it: its
 * length in bytes and its SHA-256. The file and the download come in
 * through MasterFiles, so the tests run it against memory.
 * scripts/esa-images.ts passes the real ones.
 */

/** What ESA's feed lists for a master. Either may be missing. */
export interface ListedMaster {
  size?: number;
  checksum?: string;
}

/** The master's file on disk, and the download that fills it. */
export interface MasterFiles {
  /** The file's length in bytes, 0 when there is none. */
  size(): Promise<number>;
  /** Download the master: onto the end of the file with `resume`, or into an empty one without. */
  fetch(resume: boolean): Promise<void>;
  read(): Promise<Uint8Array>;
  /** Delete the file, because of `reason`. */
  discard(reason: string): Promise<void>;
}

/** Why a master's bytes do not match ESA's listing, or null when they do. */
export function masterMismatch(bytes: Uint8Array, listed: ListedMaster): string | null {
  if (listed.size !== undefined && bytes.byteLength !== listed.size) {
    return `the master is ${bytes.byteLength} bytes, ESA lists ${listed.size}`;
  }
  if (listed.checksum) {
    const sum = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
    if (sum !== listed.checksum) return `the master's SHA-256 is ${sum}, ESA lists ${listed.checksum}`;
  }
  return null;
}

/**
 * The master's bytes, once they match ESA's listing. A file shorter than
 * the listed size is resumed, and one of that size is kept as it is. A file
 * that fails a check is deleted and fetched again from the start, once, and
 * so is one longer than listed, which resuming cannot fix: curl asks for a
 * range past the end and takes the server's refusal as a finished download.
 * Throws with the mismatch when the fresh copy fails too.
 */
export async function checkedMaster(listed: ListedMaster, files: MasterFiles): Promise<Uint8Array> {
  const have = await files.size();
  let fresh = false;
  if (listed.size !== undefined && have > listed.size) {
    await files.discard(`the master is ${have} bytes, longer than the ${listed.size} ESA lists`);
    fresh = true;
  }
  if (listed.size === undefined || have !== listed.size) await files.fetch(!fresh);
  let bytes = await files.read();
  let mismatch = masterMismatch(bytes, listed);
  if (mismatch && !fresh) {
    // Without this, a damaged master of the right size would never be fetched
    // again, and every later run would drop the image.
    await files.discard(mismatch);
    await files.fetch(false);
    bytes = await files.read();
    mismatch = masterMismatch(bytes, listed);
  }
  if (mismatch) throw new Error(mismatch);
  return bytes;
}
