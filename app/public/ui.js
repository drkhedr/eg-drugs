// Small DOM helpers. Text always goes in as text nodes, never as HTML.
export function h(tag, props, ...kids) {
  const el = tag.startsWith('svg:') ? document.createElementNS('http://www.w3.org/2000/svg', tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

let timer;
export function toast(message) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.className = 'on';
  clearTimeout(timer);
  timer = setTimeout(() => (t.className = ''), 3500);
}

let ids = 0;
export function field(label, input, hint) {
  const id = `f${++ids}`;
  input.id = id;
  const hid = hint ? `${id}h` : null;
  if (hid) input.setAttribute('aria-describedby', hid);
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint && h('p', { class: 'hint', id: hid }, hint));
}

export const more = (title, ...kids) => h('details', null, h('summary', null, title), ...kids);
export const list = (items) => h('ul', null, items.map((i) => h('li', null, i)));
export const notice = (kind, title, text) => h('div', { class: `notice ${kind}` }, h('strong', null, title), text && h('p', null, text));
export const date = (ms) => (ms ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');

/** Runs an action from a button: disables it while running and reports failures. */
export const act = (fn) => async (e) => {
  e.preventDefault();
  const b = e.submitter || e.currentTarget;
  if (b.disabled) return;
  b.disabled = true;
  try {
    await fn(e);
  } catch (err) {
    toast(err.message);
  } finally {
    b.disabled = false;
  }
};

export function confirmBox(title, text, action) {
  return new Promise((resolve) => {
    const d = h('dialog', { 'aria-label': title },
      h('h2', null, title), h('p', null, text),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => d.close('yes') }, action),
        h('button', { class: 'btn quiet', onclick: () => d.close() }, 'Cancel')));
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); });
    document.body.append(d);
    d.showModal();
  });
}
