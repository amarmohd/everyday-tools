// How it works: a narrated tour, with a button for each tool. The film is made of media/how.*
import { h, fill, url, clock } from '../util.js';
import { head, problem, icon } from '../ui.js';
import { open, TOOLS, drawing } from '../main.js';

export default async function how() {
  const { length, chapters } = await (await fetch(url('media/how.json'))).json();
  const at = s => clock(s).replace(/\.\d$/, '');
  const stage = h('div', { class: 'film' }), note = h('div');
  let video, loading;

  // The whole film is fetched before it plays, so jumping to a tool works on every host and browser.
  async function play(from) {
    if (!video) {
      if (loading) return;
      loading = true;
      fill(note);
      start.querySelector('.label').textContent = 'Loading…';
      try {
        const r = await fetch(url('media/how.mp4'));
        if (!r.ok) throw new Error(r.status);
        video = h('video', { controls: true, playsInline: true, src: URL.createObjectURL(new Blob([await r.arrayBuffer()], { type: 'video/mp4' })), 'aria-label': 'How EZTools works' },
          h('track', { kind: 'captions', srclang: 'en', label: 'English', src: url('media/how.vtt') }));
        video.addEventListener('timeupdate', mark);
        video.addEventListener('error', () => fill(note, problem('This browser cannot play the video. The full text is below.')));
        fill(stage, video);
        video.focus();
      } catch {
        start.querySelector('.label').textContent = 'Play the video';
        return fill(note, problem('The video did not load. Check your connection, then try again. The full text is below.'));
      } finally { loading = false; }
    }
    if (from != null) video.currentTime = from;
    video.play().catch(() => { /* the controls are there to press */ });
  }
  const start = h('button', { type: 'button', class: 'poster', onclick: () => play() },
    h('img', { src: url('media/how.jpg'), alt: '' }), h('span', { class: 'btn big' }, icon('play'), h('span', { class: 'label' }, 'Play the video')));
  fill(stage, start);

  const buttons = chapters.map(c => {
    const t = TOOLS.find(t => t.id === c.id);
    return h('button', { type: 'button', class: 'chapter', onclick: () => { stage.scrollIntoView({ block: 'nearest' }); play(c.at); } }, t ? drawing(t.id) : h('span', { class: 'ico' }, icon(c.id === 'end' ? 'idea' : 'plus')), h('span', {}, t ? t.name : c.id === 'end' ? 'Suggest a tool' : 'Start with a file'), h('span', { class: 'hint' }, at(c.at)));
  });
  function mark() {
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
