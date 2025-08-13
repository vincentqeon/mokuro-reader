<script lang="ts">
  import { clamp, promptConfirmation } from '$lib/util';
  import { browser } from '$app/environment';
  import type { Page } from '$lib/types';
  import { settings } from '$lib/settings';
  import { imageToWebp, showCropper, updateLastCard } from '$lib/anki-connect';
  import { volumes } from '$lib/settings/volume-data';
  import { volume as currentVolume } from '$lib/catalog';

  export let page: Page;
  export let src: File;

  $: currentVolumeId = $currentVolume?.mokuroData.volume_uuid;
  $: translations = currentVolumeId ? $volumes?.[currentVolumeId]?.translations : undefined;

  $: textBoxes = page.blocks
    .map((block) => {
      const { img_height, img_width } = page;
      const { box, font_size, lines, vertical } = block;

      let [_xmin, _ymin, _xmax, _ymax] = box;

      const xmin = clamp(_xmin, 0, img_width);
      const ymin = clamp(_ymin, 0, img_height);
      const xmax = clamp(_xmax, 0, img_width);
      const ymax = clamp(_ymax, 0, img_height);

      const width = xmax - xmin;
      const height = ymax - ymin;
      const area = width * height;

      const displayLines = $settings.showTranslations && translations
        ? lines.map((line) => translations?.[line] || line)
        : lines;

      const textBox = {
        left: `${xmin}px`,
        top: `${ymin}px`,
        width: `${width}px`,
        height: `${height}px`,
        fontSize: $settings.fontSize === 'auto' ? `${font_size}px` : `${$settings.fontSize}pt`,
        writingMode: vertical ? 'vertical-rl' : 'horizontal-tb',
        lines: displayLines,
        area
      };

      return textBox;
    })
    .sort(({ area: a }, { area: b }) => {
      return b - a;
    });

  $: fontWeight = $settings.boldFont ? 'bold' : '400';
  $: display = $settings.displayOCR ? 'block' : 'none';
  $: border = $settings.textBoxBorders ? '1px solid red' : 'none';
  $: contenteditable = $settings.textEditable;

  $: triggerMethod = $settings.ankiConnectSettings.triggerMethod || 'both';

  function escapeHtml(text: string) {
    return text
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function isJapanese(line: string) {
    return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(line);
  }

  let kuroshiro: any = undefined;
  let kuromojiAnalyzer: any = undefined;
  let kuroInitialized = false;
  const furiganaCache = new Map<string, string>();

  async function ensureKuroshiro() {
    if (!browser) return;
    if (kuroInitialized) return;
    const [{ default: Kuroshiro }, { default: KuromojiAnalyzer }] = await Promise.all([
      import('kuroshiro'),
      import('kuroshiro-analyzer-kuromoji')
    ]);
    kuroshiro = new Kuroshiro();
    kuromojiAnalyzer = new KuromojiAnalyzer({ dicPath: '/kuromoji/dict' });
    await kuroshiro.init(kuromojiAnalyzer);
    kuroInitialized = true;
  }

  async function convertLinesToFurigana(lines: string[]) {
    if (!$settings.showFurigana) return;
    await ensureKuroshiro();
    const toConvert = Array.from(new Set(lines.filter((l) => isJapanese(l) && !furiganaCache.has(l))));
    if (toConvert.length === 0) return;
    for (const line of toConvert) {
      try {
        const html = await kuroshiro.convert(line, { mode: 'furigana', to: 'hiragana' });
        furiganaCache.set(line, html);
      } catch (_err) {
        // Fallback: just escape the line
        furiganaCache.set(line, escapeHtml(line));
      }
    }
  }

  $: if (browser && $settings.showFurigana) {
    // Queue conversions for the currently visible text boxes
    const allLines: string[] = [];
    textBoxes?.forEach((tb) => allLines.push(...tb.lines));
    convertLinesToFurigana(allLines);
  }

  function getLineHtml(line: string) {
    const cached = furiganaCache.get(line);
    return cached || escapeHtml(line);
  }

  async function onUpdateCard(lines: string[]) {
    if ($settings.ankiConnectSettings.enabled) {
      const sentence = lines.join(' ');
      if ($settings.ankiConnectSettings.cropImage) {
        showCropper(URL.createObjectURL(src), sentence);
      } else {
        promptConfirmation('Add image to last created anki card?', async () => {
          const imageData = await imageToWebp(src, $settings);
          updateLastCard(imageData, sentence);
        });
      }
    }
  }

  function onContextMenu(event: Event, lines: string[]) {
    if (triggerMethod === 'both' || triggerMethod === 'rightClick') {
      event.preventDefault();
      onUpdateCard(lines);
    }
  }

  function onDoubleTap(event: Event, lines: string[]) {
    if (triggerMethod === 'both' || triggerMethod === 'doubleTap') {
      event.preventDefault();
      onUpdateCard(lines);
    }
  }
</script>

{#each textBoxes as { fontSize, height, left, lines, top, width, writingMode }, index (`textBox-${index}`)}
  <div
    class="textBox"
    style:width
    style:height
    style:left
    style:top
    style:font-size={fontSize}
    style:font-weight={fontWeight}
    style:display
    style:border
    style:writing-mode={writingMode}
    role="none"
    on:contextmenu={(e) => onContextMenu(e, lines)}
    on:dblclick={(e) => onDoubleTap(e, lines)}
    {contenteditable}
  >
    {#each lines as line}
      {#if $settings.showFurigana && isJapanese(line)}
        <p>{@html getLineHtml(line)}</p>
      {:else}
        <p>{line}</p>
      {/if}
    {/each}
  </div>
{/each}

<style>
  .textBox {
    color: black;
    padding: 0;
    position: absolute;
    line-height: 1.1em;
    font-size: 16pt;
    white-space: nowrap;
    border: 1px solid rgba(0, 0, 0, 0);
    z-index: 11;
  }

  .textBox:focus,
  .textBox:hover {
    background: rgb(255, 255, 255);
    border: 1px solid rgba(0, 0, 0, 0);
  }

  .textBox p {
    display: none;
    white-space: nowrap;
    letter-spacing: 0.1em;
    line-height: 1.1em;
    margin: 0;
    background-color: rgb(255, 255, 255);
    font-weight: var(--bold);
    z-index: 11;
  }

  .textBox:focus p,
  .textBox:hover p {
    display: table;
  }
</style>
