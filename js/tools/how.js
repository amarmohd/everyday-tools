// How it works: a narrated tour, with a button for each tool. The film is made of media/how.*
import { h, fill, url, clock } from '../util.js';
import { head, problem, icon } from '../ui.js';
import { open, TOOLS, drawing } from '../main.js';

export default async function how() {
  const { length, chapters } = await (await fetch(url('media/how.json'))).json();
  const at = s => clock(s).replace(/\.\d$/, '');
  const stage = h('div', { class: 'film' }), note = h('div');
  let video, whole, from = 0;

  // The film streams. A host that cannot send it in parts gets the slower way: fetch it all, then play.
  function play(to) {
    if (to != null) from = to;
    if (!video) {
      video = h('video', { controls: true, playsInline: true, preload: 'auto', poster: url('media/how.jpg'), 'aria-label': 'How EZTools works' },
        h('track', { kind: 'captions', srclang: 'en', label: 'English', src: url('media/how.vtt') }));
      video.addEventListener('timeupdate', mark);
      video.addEventListener('error', fetchAll);
      video.addEventListener('loadedmetadata', () => {
        if (!whole && !(video.seekable.length && video.seekable.end(0) > 1)) return fetchAll();
        if (from) video.currentTime = from;
      });
      video.src = url('media/how.mp4');
      fill(note);
      fill(stage, video);
      video.focus();
    } else if (to != null && video.readyState) video.currentTime = to;
    video.play().catch(() => { /* the controls are there to press */ });
  }
  async function fetchAll() {
    if (whole) return failed('This browser cannot play the video. The full text is below.');
    whole = true;
    const mine = video, say = h('p', { class: 'hint', role: 'status' }, 'Loading the video…');
    mine.pause();
    fill(note, say);
    try {
      const r = await fetch(url('media/how.mp4'));
      if (!r.ok) throw new Error(r.status);
      const size = Number(r.headers.get('content-length')), reader = r.body.getReader(), parts = [];
      for (let got = 0; ;) {
        // Nothing for 20 seconds means the connection is stuck.
        let timer;
        const { done, value } = await Promise.race([reader.read(), new Promise((_, no) => { timer = setTimeout(() => no(new Error('stuck')), 20000); })]).finally(() => clearTimeout(timer));
        if (done) break;
        parts.push(value);
        got += value.length;
        if (size >= got) say.textContent = `Loading the video… ${Math.round(got / size * 100)}%`;
      }
      fill(note);
      mine.src = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }));
      mine.play().catch(() => { /* the controls are there to press */ });
    } catch { failed('The video did not load. Check your connection, then try again. The full text is below.'); }
  }
  function failed(why) {
    video = null; whole = false;
    fill(stage, start);
    fill(note, problem(why));
  }
  const start = h('button', { type: 'button', class: 'poster', onclick: () => play(0) },
    h('img', { src: url('media/how.jpg'), alt: '' }), h('span', { class: 'btn big' }, icon('play'), h('span', { class: 'label' }, 'Play the video')));
  fill(stage, start);

  const buttons = chapters.map(c => {
    const t = TOOLS.find(t => t.id === c.id);
    return h('button', { type: 'button', class: 'chapter', onclick: () => { stage.scrollIntoView({ block: 'nearest' }); play(c.at); } }, t ? drawing(t.id) : h('span', { class: 'ico' }, icon(c.id === 'end' ? 'idea' : 'plus')), h('span', {}, t ? t.name : c.id === 'end' ? 'Suggest a tool' : 'Start with a file'), h('span', { class: 'hint' }, at(c.at)));
  });
  function mark() {
    if (!video) return;
    const now = chapters.findLastIndex(c => c.at <= video.currentTime + 0.05);
    buttons.forEach((b, i) => i === now ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
  }
  return {
    el: h('div', { class: 'tool' }, head('How it works', `Every tool in ${Math.round(length / 60) === 1 ? 'a minute' : 'about ' + Math.round(length / 60) + ' minutes'}. Play it through, or jump to the tool you need.`),
      stage, note, h('div', { class: 'chapters', role: 'group', 'aria-label': 'Jump to' }, buttons),
      h('details', { class: 'script' }, h('summary', {}, 'Read it instead'), chapters.map(c => h('p', {}, c.lines.join(' ')))),
      h('p', { class: 'hint' }, 'The narrator is a computer voice.')),
    receive: items => open('home', items),
  };
}
