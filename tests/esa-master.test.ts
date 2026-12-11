import { describe, expect, test } from 'bun:test';
import { checkedMaster, masterMismatch, type ListedMaster, type MasterFiles } from '../scripts/esa-master';

const SERVED = new Uint8Array(Array.from({ length: 64 }, (_, i) => i));
const LISTED: ListedMaster = {
  size: SERVED.byteLength,
  checksum: new Bun.CryptoHasher('sha256').update(SERVED).digest('hex'),
};

/** A master file in memory, and a server that sends SERVED as curl would: a resume past the end changes nothing. */
function filesHolding(start: Uint8Array | null, served: Uint8Array = SERVED) {
  let disk = start;
  const fetches: boolean[] = [];
  const discarded: string[] = [];
  const files: MasterFiles = {
    size: async () => disk?.byteLength ?? 0,
    fetch: async (resume) => {
      fetches.push(resume);
      if (resume && disk) {
        if (disk.byteLength < served.byteLength) disk = new Uint8Array([...disk, ...served.slice(disk.byteLength)]);
      } else {
        disk = served.slice();
      }
    },
    read: async () => disk ?? new Uint8Array(),
    discard: async (reason) => {
      discarded.push(reason);
      disk = null;
    },
  };
  return { files, fetches, discarded };
}

function damaged(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice();
  copy[10] = 255;
  return copy;
}

describe('fetching a master', () => {
  test('keeps a master that matches, without fetching it', async () => {
    const { files, fetches } = filesHolding(SERVED.slice());
    expect(await checkedMaster(LISTED, files)).toEqual(SERVED);
    expect(fetches).toEqual([]);
  });

  test('resumes a master cut short, and starts one that is missing', async () => {
    const partial = filesHolding(SERVED.slice(0, 20));
    expect(await checkedMaster(LISTED, partial.files)).toEqual(SERVED);
    expect(partial.fetches).toEqual([true]);

    const missing = filesHolding(null);
    expect(await checkedMaster(LISTED, missing.files)).toEqual(SERVED);
    expect(missing.fetches).toEqual([true]);
  });

  test('fetches a damaged master of the right length again from the start', async () => {
    const { files, fetches, discarded } = filesHolding(damaged(SERVED));
    expect(await checkedMaster(LISTED, files)).toEqual(SERVED);
    expect(fetches).toEqual([false]);
    expect(discarded).toEqual([expect.stringContaining('SHA-256')]);
  });

  test('fetches a master longer than listed again from the start, since resuming cannot shorten it', async () => {
    const { files, fetches, discarded } = filesHolding(new Uint8Array([...SERVED, 1, 2, 3]));
    expect(await checkedMaster(LISTED, files)).toEqual(SERVED);
    expect(fetches).toEqual([false]);
    expect(discarded).toEqual([expect.stringContaining('longer than')]);
  });

  test('starts again once when a resumed master fails its checksum', async () => {
    // The start on disk was damaged before the download was cut short.
    const { files, fetches } = filesHolding(damaged(SERVED).slice(0, 20));
    expect(await checkedMaster(LISTED, files)).toEqual(SERVED);
    expect(fetches).toEqual([true, false]);
  });

  test('gives up when the fresh copy fails too, and says why', async () => {
    const { files, fetches } = filesHolding(null, damaged(SERVED));
    await expect(checkedMaster(LISTED, files)).rejects.toThrow(/SHA-256 is [0-9a-f]{64}, ESA lists/);
    expect(fetches).toEqual([true, false]);
  });

  test('checks the checksum alone when ESA lists no length', async () => {
    const { files, fetches } = filesHolding(SERVED.slice());
    expect(await checkedMaster({ checksum: LISTED.checksum }, files)).toEqual(SERVED);
    // Resumed, as before: curl finds the file whole and leaves it.
    expect(fetches).toEqual([true]);
  });
});

test('a master matches when its length and SHA-256 are the ones ESA lists', () => {
  expect(masterMismatch(SERVED, LISTED)).toBeNull();
  expect(masterMismatch(SERVED.slice(1), LISTED)).toBe(`the master is 63 bytes, ESA lists 64`);
  expect(masterMismatch(damaged(SERVED), LISTED)).toMatch(/^the master's SHA-256 is /);
  expect(masterMismatch(damaged(SERVED), {})).toBeNull();
});
