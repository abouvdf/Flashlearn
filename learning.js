const newId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
const courseList = () => Array.isArray(db.courses) ? db.courses : [];
const courses = courseList;
const lines = value => String(value).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const safeImage = value => typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);

function renderAnswer(card) {
  if (card.format === 'process') {
    return `<div class="answer"><ol class="flow">${lines(card.a).map(step => `<li>${esc(step)}</li>`).join('')}</ol></div>`;
  }
  if (card.format === 'image' && safeImage(card.image)) {
    return `<div class="answer"><figure><a href="${card.image}" download="schema.${card.image.split('/')[1].split(';')[0]}" aria-label="Télécharger le schéma"><img src="${card.image}" alt="${esc(card.a)}"></a><figcaption>${esc(card.a)}</figcaption></figure></div>`;
  }
  return `<div class="answer">${esc(card.a)}</div>`;
}

function renderCards(main, card) {
  const subjects = groups();
  const options = subjects.map((subject, index) =>
    `<option value="${index}" ${card?.group === subject ? 'selected' : ''}>${esc(subject)}</option>`).join('');
  main.innerHTML = `<section><h2>${card ? 'Modifier la carte' : 'Nouvelle carte'}</h2><form id="add">
    <label>Matière<select name="subject" required>
    <option value="">Choisir une matière</option>${options}
    <option value="new" ${subjects.length ? '' : 'selected'}>Nouvelle matière…</option>
    </select></label>
    <label id="new-subject">Nom de la matière<input name="group" placeholder="Ex. SAP HCM"></label>
    <label>Question<textarea name="q" required>${esc(card?.q ?? '')}</textarea></label>
    <label>Format de la réponse<select name="format">
      <option value="text">Texte</option><option value="process">Processus en étapes</option><option value="image">Schéma (image)</option>
    </select></label>
    <label><span id="answer-label">Réponse</span><textarea name="a" required>${esc(card?.a ?? '')}</textarea></label>
    <label id="diagram">Image du schéma (PNG, JPEG ou WebP, 1 Mo maximum)<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label>
    <p id="card-error" class="notice" role="status"></p>
    <div class="actions"><button>Enregistrer</button>${card ? '<button type="button" class="alt" onclick="go(\'Cartes\')">Annuler</button>' : ''}</div>
    </form></section><section><h2>Mes cartes</h2><label>Rechercher<input id="search" value="${esc(filter)}"></label><div id="items"></div></section>`;
  const form = $('add');
  const fields = form.elements;
  fields.format.value = ['process', 'image'].includes(card?.format) ? card.format : 'text';
  function showFields() {
    const newSubject = fields.subject.value === 'new';
    $('new-subject').hidden = !newSubject;
    fields.group.required = newSubject;
    $('diagram').hidden = fields.format.value !== 'image';
    fields.image.required = fields.format.value === 'image' && !safeImage(card?.image);
    $('answer-label').textContent = {
      text: 'Réponse',
      process: 'Étapes du processus (une par ligne)',
      image: 'Description du schéma'
    }[fields.format.value];
  }
  fields.subject.onchange = showFields;
  fields.format.onchange = showFields;
  showFields();
  form.onsubmit = async event => {
    event.preventDefault();
    const data = new FormData(form);
    const group = data.get('subject') === 'new' ? data.get('group').trim() : subjects[Number(data.get('subject'))];
    const q = data.get('q').trim();
    const a = data.get('a').trim();
    const format = data.get('format');
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      if (!group || !q || !a) throw Error('Renseigne la matière, la question et la réponse.');
      let image;
      if (format === 'image') {
        const file = data.get('image');
        image = card?.image;
        if (file.size) {
          if (file.size > 1000000 || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
            throw Error('Choisis un fichier PNG, JPEG ou WebP de 1 Mo maximum.');
          }
          image = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(Error('Impossible de lire cette image.'));
            reader.readAsDataURL(file);
          });
        }
        if (!safeImage(image)) throw Error('Ajoute une image au schéma.');
      }
      if (!form.isConnected) return;
      const previous = db.cards;
      const updated = {
        ...(card ?? {id: newId(), due: day(), level: 0, ok: 0, no: 0}),
        group, q, a, format, image
      };
      db.cards = card ? previous.map(item => item === card ? updated : item) : [...previous, updated];
      try { save(); }
      catch {
        db.cards = previous;
        throw Error('Enregistrement impossible. Vérifie l’espace disponible dans le navigateur.');
      }
      render();
    } catch (error) {
      if (form.isConnected) $('card-error').textContent = error.message;
    } finally { button.disabled = false; }
  };
  $('search').oninput = event => {
    filter = event.target.value;
    items();
  };
  items();
}

function saveLearning(change, message) {
  const snapshot = {...db};
  Object.assign(db, change);
  try { save(); }
  catch {
    db = snapshot;
    message.textContent = 'Enregistrement impossible. Vérifie l’espace disponible.';
    return false;
  }
  return true;
}

let activeCourse = '';
let activeLesson = '';

function renderCourses(main) {
  const course = courses().find(item => item.id === activeCourse);
  const lesson = course?.lessons.find(item => item.id === activeLesson);
  if (lesson) {
    renderLesson(main, course, lesson);
    return;
  }
  const entries = course ? course.lessons : courses();
  main.innerHTML = `<section>${course ? '<button id="back-course" class="alt">Toutes les formations</button>' : ''}
    <h2>${course ? esc(course.name) : 'Formations'}</h2>
    <ul>${entries.map((entry, index) => `<li class="item"><button class="alt" data-entry="${index}">${esc(entry.name)}</button></li>`).join('')}</ul>
    <form id="learning-add"><label>${course ? 'Nom de la leçon' : 'Nom de la formation'}<input name="name" required></label>
    <button>${course ? 'Ajouter la leçon' : 'Créer la formation'}</button><p class="notice" role="status"></p></form></section>`;
  if (course) $('back-course').onclick = () => {activeCourse = ''; render();};
  main.querySelectorAll('[data-entry]').forEach(button => {
    button.onclick = () => {
      const entry = entries[Number(button.dataset.entry)];
      if (course) activeLesson = entry.id;
      else activeCourse = entry.id;
      render();
    };
  });
  const form = $('learning-add');
  form.onsubmit = event => {
    event.preventDefault();
    const name = form.elements.namedItem('name').value.trim();
    const message = form.querySelector('[role=status]');
    if (!name) return;
    if (entries.some(entry => entry.name.localeCompare(name, 'fr', {sensitivity:'accent'}) === 0)) {
      message.textContent = 'Ce nom est déjà utilisé.';
      return;
    }
    const id = newId();
    const updated = course
      ? courses().map(item => item === course ? {...item, lessons: [...item.lessons, {id, name, started: day()}]} : item)
      : [...courses(), {id, name, lessons: []}];
    if (saveLearning({courses: updated}, message)) {
      if (course) activeLesson = id;
      else activeCourse = id;
      render();
    }
  };
}

function renderLesson(main, course, lesson) {
  const fields = [
    ['notes', 'Notes de cours'], ['questions', 'Questions et mots-clés (Cornell)'],
    ['summary', 'Synthèse personnelle'], ['branches', 'Carte mentale (une idée par ligne)'],
    ['test', 'Question d’auto-test'], ['key', 'Corrigé de l’auto-test'],
    ['exercise', 'Consigne de l’exercice'], ['solution', 'Corrigé de l’exercice']
  ];
  main.innerHTML = `<section><button id="back-lesson" class="alt">${esc(course.name)}</button><h2>${esc(lesson.name)}</h2>
    <form id="lesson-form">
    <details><summary>Modifier les supports de la leçon</summary>
      ${fields.map(([name, label]) => `<label>${label}<textarea name="${name}">${esc(lesson[name] ?? '')}</textarea></label>`).join('')}
      <label>Temps d’apprentissage (minutes)<input type="number" name="minutes" min="0" step="1" value="${Number(lesson.minutes) || 0}"></label>
      <button>Enregistrer les supports</button><p class="notice" role="status"></p>
    </details></form>
    ${lesson.branches ? `<h3>Carte mentale</h3><b>${esc(lesson.name)}</b><ul class="mind">${lines(lesson.branches).map(branch => `<li>${esc(branch)}</li>`).join('')}</ul>` : ''}
    </section>
    ${practice('recall', 'Rappel libre du soir', 'Restitue la leçon de mémoire.', lesson.summary || lesson.notes, lesson)}
    ${lesson.test ? practice('test', 'Auto-test', lesson.test, lesson.key, lesson) : ''}
    ${lesson.exercise ? practice('exercise', 'Exercice pratique', lesson.exercise, lesson.solution, lesson) : ''}`;
  $('back-lesson').onclick = () => {activeLesson = ''; render();};
  function update(data, message) {
    const updated = courses().map(item => item === course ? {
      ...item, lessons: item.lessons.map(entry => entry === lesson ? {...entry, ...data} : entry)
    } : item);
    if (saveLearning({courses: updated}, message)) render();
  }
  const form = $('lesson-form');
  form.onsubmit = event => {
    event.preventDefault();
    update(Object.fromEntries(new FormData(form)), form.querySelector('[role=status]'));
  };
  main.querySelectorAll('[data-practice]').forEach(form => {
    form.onsubmit = event => {
      event.preventDefault();
      const answer = form.elements.answer.value.trim();
      if (!answer) return;
      const attempt = {answer, date: day()};
      update({attempts: {...lesson.attempts, [form.dataset.practice]: attempt}}, form.querySelector('[role=status]'));
    };
  });
}

function practice(kind, title, prompt, correction, lesson) {
  const attempt = lesson.attempts?.[kind];
  return `<section><h3>${title}</h3><p class="answer">${esc(prompt)}</p>
    <form data-practice="${kind}"><label>Ta réponse<textarea name="answer" required>${esc(attempt?.answer ?? '')}</textarea></label>
    <button>Enregistrer ma réponse</button><p class="notice" role="status"></p></form>
    ${attempt && correction ? `<details><summary>Comparer avec le support</summary><p class="answer">${esc(correction)}</p></details>` : ''}</section>`;
}

function lessonAgenda() {
  const entries = courses().flatMap(course => course.lessons.flatMap(lesson => {
    const final = new Date(lesson.started);
    final.setDate(final.getDate() + 180);
    return [
      {when: lesson.started, title: 'Rappel libre du soir', done: lesson.attempts?.recall},
      {when: +final, title: 'Bilan de la leçon à J+180', done: false}
    ].filter(entry => !entry.done && entry.when <= after(180))
      .map(entry => ({...entry, lesson: lesson.name, course: course.name}));
  })).sort((a, b) => a.when - b.when);
  return `<section><h2>Échéances des leçons</h2>${entries.length ? entries.map(entry =>
    `<div class="item"><small>${date(entry.when)} · ${esc(entry.course)}</small><br>${esc(entry.lesson)} · ${entry.title}</div>`).join('') :
    '<p>Aucune échéance de leçon.</p>'}</section>`;
}

function learningDashboard() {
  const lessons = courses().flatMap(course => course.lessons);
  const minutes = lessons.reduce((total, lesson) => total + (Number(lesson.minutes) || 0), 0);
  const recalls = lessons.filter(lesson => lesson.attempts?.recall).length;
  return `<section><h2>Progression</h2><p>${courses().length} formations · ${lessons.length} leçons · ${minutes} min déclarées</p>
  <p>${recalls} rappels libres réalisés</p><button onclick="go('Formations')">Ouvrir les formations</button></section>`;
}

function validLearningBackup(data) {
  if (!data || !Array.isArray(data.cards)) return false;
  if (data.cards.some(card => !card || (card.format === 'image' && !safeImage(card.image)))) return false;
  if (data.courses === undefined) return true;
  return Array.isArray(data.courses) && data.courses.every(course =>
    course && typeof course.id === 'string' && typeof course.name === 'string' &&
    Array.isArray(course.lessons) && course.lessons.every(lesson =>
      lesson && typeof lesson.id === 'string' && typeof lesson.name === 'string' &&
      Number.isFinite(lesson.started)));
}
