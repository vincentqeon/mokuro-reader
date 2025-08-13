<script lang="ts">
  import { AccordionItem, Button, Fileupload, Label, Select, Textarea } from 'flowbite-svelte';
  import { catalog } from '$lib/catalog';
  import { page as pageStore } from '$app/stores';
  import type { Page } from '$lib/types';
  import { volumes, setTranslations, clearTranslations } from '$lib/settings/volume-data';
  import { promptConfirmation } from '$lib/util';

  $: currentVolume = $catalog
    ?.find((item) => item.id === $pageStore.params.manga)
    ?.manga.find((item) => item.mokuroData.volume_uuid === $pageStore.params.volume);

  $: pages = currentVolume?.mokuroData.pages || [];
  $: volumeId = currentVolume?.mokuroData.volume_uuid || '';

  function collectLines(pages: Page[]) {
    const lines: string[] = [];
    pages.forEach((p) => p.blocks.forEach((b) => b.lines.forEach((l) => lines.push(l))));
    return Array.from(new Set(lines));
  }

  $: uniqueLines = collectLines(pages);
  $: exportText = uniqueLines.join('\n');

  function downloadExport() {
    const blob = new Blob([exportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentVolume?.mokuroData.title || 'mokuro'}-lines.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyExport() {
    await navigator.clipboard.writeText(exportText);
  }

  let importText = '';

  function parseTranslations(text: string): Record<string, string> {
    // Accept either TSV (original<TAB>translation) or JSON {"original":"translation"}
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj === 'object') return obj as Record<string, string>;
    } catch {}
    const map: Record<string, string> = {};
    text
      .split(/\r?\n/) 
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((line) => {
        const [orig, trans] = line.split('\t');
        if (orig && trans !== undefined) map[orig] = trans;
      });
    return map;
  }

  function handleFile(event: CustomEvent<FileList>) {
    const files = event.detail;
    if (files && files[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        importText = String(reader.result || '');
      };
      reader.readAsText(files[0]);
    }
  }

  function applyImport() {
    const map = parseTranslations(importText);
    if (volumeId) setTranslations(volumeId, map);
  }

  function wipeTranslations() {
    promptConfirmation('Clear all translations for this volume?', () => {
      if (volumeId) clearTranslations(volumeId);
    });
  }

  // Advanced export (per occurrence)
  type Occurrence = { id: string; text: string };
  function collectOccurrences(pages: Page[]): Occurrence[] {
    const items: Occurrence[] = [];
    pages.forEach((p, pi) =>
      p.blocks.forEach((b, bi) =>
        b.lines.forEach((l, li) => {
          const id = `p${pi + 1}-b${bi + 1}-l${li + 1}`;
          items.push({ id, text: l });
        })
      )
    );
    return items;
  }

  $: occurrences = collectOccurrences(pages);
  $: advancedTSV = occurrences.map(({ id, text }) => `${id}\t${text}`).join('\n');
  $: advancedJSON = JSON.stringify(
    Object.fromEntries(occurrences.map(({ id, text }) => [id, text])),
    null,
    2
  );

  let advancedFormat: 'tsv' | 'json' = 'tsv';
  $: advancedPreview = advancedFormat === 'tsv' ? advancedTSV : advancedJSON;

  function downloadAdvanced() {
    const mime = advancedFormat === 'tsv' ? 'text/tab-separated-values' : 'application/json';
    const blob = new Blob([advancedPreview], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const suffix = advancedFormat === 'tsv' ? 'tsv' : 'json';
    a.href = url;
    a.download = `${currentVolume?.mokuroData.title || 'mokuro'}-advanced.${suffix}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyAdvanced() {
    await navigator.clipboard.writeText(advancedPreview);
  }
</script>

<AccordionItem>
  <span slot="header">Translations</span>
  <div class="flex flex-col gap-4">
    <div class="flex flex-col gap-2">
      <Label>Export unique lines</Label>
      <Textarea rows="8" value={exportText} readonly />
      <div class="flex gap-2">
        <Button size="sm" on:click={copyExport}>Copy</Button>
        <Button size="sm" on:click={downloadExport}>Download</Button>
      </div>
    </div>

    <hr class="border-gray-100 opacity-10" />

    <div class="flex flex-col gap-2">
      <Label>Advanced export (per occurrence)</Label>
      <div class="flex gap-2 items-center">
        <Select size="sm" items={[{ value: 'tsv', name: 'TSV' }, { value: 'json', name: 'JSON' }]} bind:value={advancedFormat} />
        <Button size="sm" on:click={copyAdvanced}>Copy</Button>
        <Button size="sm" on:click={downloadAdvanced}>Download</Button>
      </div>
      <Textarea rows="8" value={advancedPreview} readonly />
    </div>

    <hr class="border-gray-100 opacity-10" />

    <div class="flex flex-col gap-2">
      <Label>Import translations (TSV or JSON)</Label>
      <Textarea rows="6" bind:value={importText} placeholder="original\ttranslation" />
      <div class="flex gap-2 items-center">
        <Button size="sm" on:click={applyImport}>Apply</Button>
        <Fileupload color="gray" on:change={handleFile}>Upload file</Fileupload>
        <Button size="sm" color="light" on:click={wipeTranslations}>Clear</Button>
      </div>
    </div>
  </div>
</AccordionItem>


