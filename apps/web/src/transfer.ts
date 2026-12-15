import { parseScenarioJson, MAX_JSON_BYTES, type ScenarioV1 } from '@battlelab/scenario-schema';

type Download = (filename: string, content: string, mime: string) => void;
type Payload = { name: string; kind: string; file?: File };

export function readPastedMission(text: string): ScenarioV1 {
  const result = parseScenarioJson(text);
  if (!result.ok || !result.value) throw new Error(result.errors[0] ?? 'Invalid JSON');
  if (!result.value.mission) throw new Error('Use Load JSON in Files & Notes for an earlier edition.');
  return result.value;
}

// Clipboard and file downloads can be denied independently in an embedded
// browser. Keep the original, selectable text until the user leaves the sheet.
// An anchor click has no portable file-completion signal.
export class Transfer {
  private readonly area = this.get<HTMLTextAreaElement>('payload');
  private readonly note = this.get('delivery');
  private readonly entry = this.get<HTMLTextAreaElement>('entry');
  private active?: Payload;
  private accepted?: ScenarioV1;

  constructor(
    private readonly download: Download,
    load: (scenario: ScenarioV1) => void,
  ) {
    this.get('copy-text').onclick = () => void this.copy();
    this.get('select-text').onclick = () => this.select();
    this.get('share-file').onclick = () => void this.share();
    this.get('paste').onclick = () => {
      const box = this.get('receive');
      box.hidden = !box.hidden;
      this.get('paste').setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) {
        box.scrollIntoView({ block: 'nearest' });
        this.entry.focus();
      }
    };
    this.entry.maxLength = MAX_JSON_BYTES + 1; // let a clipped, oversized paste fail the parser
    this.entry.oninput = () => this.cancel();
    this.get('check-text').onclick = () => {
      this.cancel();
      try {
        const setup = readPastedMission(this.entry.value);
        this.accepted = setup;
        const people = setup.formations.reduce((n, f) => n + f.count, 0);
        this.get('checked').textContent =
          setup.name +
          ' · ' +
          people.toLocaleString('en-US') +
          ' people · ' +
          setup.mission!.orders.length +
          ' orders. Loading replaces this board and starts at tick zero.';
        const button = this.get('load-text');
        button.hidden = false;
        button.scrollIntoView({ block: 'nearest' });
      } catch (e) {
        this.get('checked').textContent = e instanceof Error ? e.message : 'Could not validate this setup.';
      }
    };
    this.get('load-text').onclick = () => {
      if (this.accepted) load(this.accepted);
    };
  }

  private get<T extends HTMLElement = HTMLElement>(key: string) {
    return document.getElementById('m-' + key) as T;
  }
  private cancel() {
    this.accepted = undefined;
    this.get('load-text').hidden = true;
    this.get('checked').textContent = '';
  }
  clear() {
    this.active = undefined;
    this.area.value = this.entry.value = '';
    this.get('transfer').hidden = this.get('receive').hidden = true;
    this.get('paste').setAttribute('aria-expanded', 'false');
    this.cancel();
  }
  offer(name: string, kind: string, contents: string, type = 'application/json') {
    const json = type === 'application/json';
    const item: Payload = { name, kind };
    this.active = item;
    this.get('transfer').hidden = false;
    this.get('file-title').textContent = kind + ' · ' + name;
    this.get('text-options').hidden = !json;
    this.area.value = json ? contents : '';
    const share = this.get('share-file');
    share.hidden = true;
    try {
      if (typeof navigator.canShare === 'function' && typeof navigator.share === 'function') {
        const file = new File([contents], name, { type: type.split(';')[0] });
        if (navigator.canShare({ files: [file] })) {
          item.file = file;
          share.hidden = false;
        }
      }
    } catch {
      /* File sharing is optional and may be denied by the embedder. */
    }
    this.get('transfer').scrollIntoView({ block: 'nearest' });
    try {
      this.download(name, contents, type);
      this.note.textContent = 'Download requested. Check your Downloads folder.';
    } catch {
      this.note.textContent = 'This browser blocked the download.';
    }
  }
  private select() {
    this.area.focus();
    this.area.select();
    this.area.setSelectionRange(0, this.area.value.length);
    this.note.textContent =
      'Use Copy in the selection menu, or press and hold the text to select it manually.';
  }
  private async copy() {
    const current = this.active;
    if (!current) return;
    try {
      await navigator.clipboard.writeText(this.area.value);
      if (current === this.active) this.note.textContent = current.kind + ' copied.';
    } catch {
      if (current === this.active) this.select();
    }
  }
  private async share() {
    const current = this.active;
    if (!current?.file) return;
    try {
      await navigator.share({ files: [current.file] });
      if (current === this.active) this.note.textContent = 'Returned from the share sheet.';
    } catch {
      if (current === this.active)
        this.note.textContent = 'Sharing cancelled or unavailable. Your session is still here.';
    }
  }
}
