import { db } from '$lib/catalog/db';
import type { Volume } from '$lib/types';
import { showSnackbar } from '$lib/util/snackbar';
import { requestPersistentStorage } from '$lib/util/upload';
import { ZipReader, BlobWriter, getMimeType, Uint8ArrayReader } from '@zip.js/zip.js';

export * from './web-import'

const zipTypes = ['zip', 'cbz', 'ZIP', 'CBZ'];
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

function normalizeVolumeKeyFromRelativePath(webkitRelativePath?: string): string | undefined {
  if (!webkitRelativePath) return undefined;
  const parts = webkitRelativePath.split('/').filter(Boolean);
  if (parts.length === 0) return undefined;
  let first = parts[0];
  // If the first segment is a file like "Vol 1.mokuro", strip extension
  if (first.includes('.')) {
    first = first.split('.').slice(0, -1).join('.');
  }
  return '/' + first;
}

export async function unzipManga(file: File) {
  const zipFileReader = new Uint8ArrayReader(new Uint8Array(await file.arrayBuffer()));
  const zipReader = new ZipReader(zipFileReader);

  const entries = await zipReader.getEntries();
  const unzippedFiles: Record<string, File> = {};

  const sortedEntries = entries.sort((a, b) => {
    return a.filename.localeCompare(b.filename, undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  })

  for (const entry of sortedEntries) {
    const mime = getMimeType(entry.filename);
    const isMokuroFile = entry.filename.split('.').pop() === 'mokuro'

    if (imageTypes.includes(mime) || isMokuroFile) {
      const blob = await entry.getData?.(new BlobWriter(mime));
      if (blob) {
        const fileName = entry.filename.split('/').pop() || entry.filename;
        const file = new File([blob], fileName, { type: mime });
        if (!file.webkitRelativePath) {
          Object.defineProperty(file, 'webkitRelativePath', {
            value: entry.filename
          })
        }
        unzippedFiles[entry.filename] = file;
      }
    }
  }

  return unzippedFiles;
}

function getDetails(file: File) {
  const { webkitRelativePath, name } = file
  const split = name.split('.');
  const ext = split.pop();
  const filename = split.join('.');
  let path = filename

  if (webkitRelativePath) {
    path = webkitRelativePath.split('.')[0]
  }

  return {
    filename,
    ext,
    path
  };
}

async function getFile(fileEntry: FileSystemFileEntry) {
  try {
    return new Promise<File>((resolve, reject) => fileEntry.file((file) => {
      if (!file.webkitRelativePath) {
        Object.defineProperty(file, 'webkitRelativePath', {
          value: fileEntry.fullPath.substring(1)
        })
      }
      resolve(file)
    }, reject));
  } catch (err) {
    console.log(err);
  }
}

export async function scanFiles(item: FileSystemEntry, files: Promise<File | undefined>[]) {
  if (item.isDirectory) {
    const directoryReader = (item as FileSystemDirectoryEntry).createReader();
    await new Promise<void>((resolve) => {
      function readEntries() {
        directoryReader.readEntries(async (entries) => {
          if (entries.length > 0) {
            for (const entry of entries) {
              if (entry.isFile) {
                files.push(getFile(entry as FileSystemFileEntry));
              } else {
                await scanFiles(entry, files);
              }
            }
            readEntries()
          } else {
            resolve();
          }
        });
      }

      readEntries()
    });
  }
}

export async function processFiles(_files: File[]) {
  const volumes: Record<string, Volume> = {};
  const mangas: string[] = [];

  const files = _files.sort((a, b) => {
    return decodeURI(a.name).localeCompare(decodeURI(b.name), undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  })

  for (const file of files) {
    const { ext, filename, path } = getDetails(file);

    if (ext === 'mokuro') {
      const mokuroData: Volume['mokuroData'] = JSON.parse(await file.text());

      if (!mangas.includes(mokuroData.title_uuid)) {
        mangas.push(mokuroData.title_uuid);
      }

      const volKey = '/' + (mokuroData.volume || filename);

      volumes[volKey] = {
        ...volumes[path],
        mokuroData,
        volumeName: mokuroData.volume || filename
      };
      continue;
    }
  }


  for (const file of files) {
    const { ext, path } = getDetails(file);
    const { type, webkitRelativePath } = file;

    const mimeType = type || getMimeType(file.name);

    if (imageTypes.includes(mimeType)) {
      if (webkitRelativePath) {
        const imageName = webkitRelativePath.split('/').at(-1);

        // Try to match existing volume key (from .mokuro) by prefix
        let volKey = '';
        Object.keys(volumes).forEach((key) => {
          if (webkitRelativePath.startsWith(key)) {
            volKey = key;
          }
        });

        // If no existing volume key, create one from top-level folder
        if (!volKey) {
          volKey = normalizeVolumeKeyFromRelativePath(webkitRelativePath) || ('/' + path);
        }

        if (volKey && imageName) {
          volumes[volKey] = {
            ...volumes[volKey],
            files: {
              ...volumes[volKey]?.files,
              [imageName]: file
            }
          };
        }
      }
      continue;
    }

    if (ext && zipTypes.includes(ext)) {
      const unzippedFiles = await unzipManga(file);

      if (files.length === 1) {
        processFiles(Object.values(unzippedFiles))
        return;
      }

      // Derive a consistent key from the unzipped entries' paths
      const firstEntryPath = Object.keys(unzippedFiles)[0];
      const normalized = normalizeVolumeKeyFromRelativePath(firstEntryPath) || ('/' + getDetails(file).filename);

      volumes[normalized] = {
        ...volumes[normalized],
        files: unzippedFiles
      };

      continue;
    }
  }

  const volEntries = Object.entries(volumes);

  if (volEntries.length > 0) {
    await requestPersistentStorage();

    const readyToSave: Volume[] = [];
    const stagedMessages: string[] = [];
    const existingStaged = await db.staging.toArray();

    function getBasenamesFromFiles(files?: Record<string, File>): Set<string> {
      const set = new Set<string>();
      if (!files) return set;
      for (const key of Object.keys(files)) {
        const base = key.split('/').pop() || key;
        set.add(base);
      }
      return set;
    }

    function getBasenamesFromMokuro(mokuro?: Volume['mokuroData']): Set<string> {
      const set = new Set<string>();
      if (!mokuro) return set;
      for (const p of mokuro.pages || []) {
        const base = (p.img_path || '').split('/').pop() || p.img_path;
        if (base) set.add(base);
      }
      return set;
    }

    for (const [keyPath, vol] of volEntries) {
      let staged = await db.staging.get(keyPath);
      const merged: Partial<Volume> = {
        mokuroData: vol.mokuroData || staged?.mokuroData,
        volumeName: vol.volumeName || staged?.volumeName,
        files: vol.files || staged?.files
      };

      const hasMokuro = Boolean(merged.mokuroData && merged.volumeName);
      const hasImages = Boolean(merged.files && Object.keys(merged.files || {}).length > 0);

      // Attempt to cross-link with other staged entries if keys don't match
      if (!staged) {
        if (hasMokuro && !hasImages) {
          const mokuroBases = getBasenamesFromMokuro(merged.mokuroData);
          const candidate = existingStaged.find((s) => {
            if (!s.files || s.mokuroData) return false;
            const fileBases = getBasenamesFromFiles(s.files);
            // Any overlap
            return [...mokuroBases].some((b) => fileBases.has(b));
          });
          if (candidate) {
            staged = candidate;
            merged.files = candidate.files;
          }
        } else if (hasImages && !hasMokuro) {
          const fileBases = getBasenamesFromFiles(merged.files as Record<string, File>);
          const candidate = existingStaged.find((s) => {
            if (!s.mokuroData || s.files) return false;
            const mokuroBases = getBasenamesFromMokuro(s.mokuroData);
            return [...fileBases].some((b) => mokuroBases.has(b));
          });
          if (candidate) {
            staged = candidate;
            merged.mokuroData = candidate.mokuroData;
            merged.volumeName = candidate.volumeName;
          }
        }
      }

      if (hasMokuro && hasImages) {
        readyToSave.push(merged as Volume);
        if (staged) await db.staging.delete(staged.id);
      } else {
        // Upsert staging
        await db.staging.put({
          id: staged?.id || keyPath,
          mokuroData: merged.mokuroData,
          volumeName: merged.volumeName,
          files: merged.files
        });
        if (!hasMokuro && hasImages) {
          stagedMessages.push('Images staged. Upload the corresponding .mokuro to complete.');
        } else if (hasMokuro && !hasImages) {
          stagedMessages.push('Metadata staged. Upload the images folder to complete.');
        }
      }
    }

    if (readyToSave.length > 0) {
      // Group by manga id (title_uuid)
      const mangasToUpdate = new Map<string, Volume[]>();
      for (const vol of readyToSave) {
        const titleId = vol.mokuroData.title_uuid;
        const list = mangasToUpdate.get(titleId) || [];
        list.push(vol);
        mangasToUpdate.set(titleId, list);
      }

      for (const [mangaId, vols] of mangasToUpdate.entries()) {
        const existingCatalog = await db.catalog.get(mangaId);
        const filtered = vols.filter((vol) => {
          return (
            !existingCatalog?.manga.some((manga) => {
              return manga.mokuroData.volume_uuid === vol.mokuroData.volume_uuid;
            }) && mangaId === vol.mokuroData.title_uuid
          );
        });

        if (filtered.length === 0) continue;

        if (existingCatalog) {
          await db.catalog.update(mangaId, { manga: [...existingCatalog.manga, ...filtered] });
        } else {
          await db.catalog.add({ id: mangaId, manga: filtered });
        }
      }
      showSnackbar('Catalog updated successfully');
    }

    // Show staging info if nothing saved
    if (readyToSave.length === 0 && stagedMessages.length > 0) {
      // Show only the first message to avoid spamming
      showSnackbar(stagedMessages[0]);
    }
  } else {
    showSnackbar('No supported files found');
  }
}
