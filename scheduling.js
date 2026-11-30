function mountScheduling(root, options = {}) {
  const workspace = root.querySelector('#scheduling-workspace');
  const status = root.querySelector('#scheduling-status');
  const refresh = root.querySelector('#scheduling-refresh');
  const escapeText = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const format = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
  const timeLabel = value => format.format(new Date(value + ':00+08:00')) + ' PHT';
  const pht = value => new Date(value + 8 * 3600_000).toISOString().slice(0, 16);
  const services = ['Guidance consultation', 'Follow-up consultation', 'Psychological testing'];
  const givenTimes = Array.from({ length: 41 }, (_, index) => {
    const hour = 8 + Math.floor(index / 4);
    const minutes = String(index % 4 * 15).padStart(2, '0');
    return `<option value="${String(hour).padStart(2, '0')}:${minutes}">${hour % 12 || 12}:${minutes} ${hour < 12 ? 'AM' : 'PM'}</option>`;
  }).join('');
  let schedule;
  let busy = false;
  let hasDrawn = false;
  let bookingMonth = "";
  let bookingDate = "";
  const requestFilters = { query: '', status: '', kind: '', date: '', order: 'newest' };
  const requestStatuses = ['Pending', 'Accepted', 'Ongoing', 'Completed', 'Declined', 'Cancelled'];

  function message(text) {
    status.textContent = text;
    status.hidden = false;
  }

  const testing = options.testing === true;
  const testEmail = 'staff@example.invalid';
  const testStaff = [
    { email: testEmail, name: 'Test Guidance Coordinator' },
    { email: 'counselor@example.invalid', name: 'Sample Guidance Counselor' },
    { email: 'associate@example.invalid', name: 'Sample Guidance Associate' },
    { email: 'testing@example.invalid', name: 'Sample Psychometrician' },
  ];

  function createPracticeSchedule() {
    const date = pht(Date.now() + 86400_000).slice(0, 10);
    return { staffMode: true, staff: testStaff, slots: [{ id: 1, starts_at: date + 'T09:00', reserved: 1 }],
      requests: [
        { id: 1, kind: 'appointment', service: 'Guidance consultation', staff_email: testEmail, student_email: 'sample-student@example.invalid', status: 'Pending', starts_at: date + 'T09:00' },
        { id: 2, kind: 'referral', service: 'Psychological testing', staff_email: testEmail, student_email: 'sample-referral@example.invalid', status: 'Pending', starts_at: null },
      ] };
  }

  const practiceSchedule = testing ? createPracticeSchedule() : null;
  let nextPracticeSlot = 2;

  function practiceApi(path, body) {
    if (!path) return practiceSchedule;
    if (path === '/slots' && body.action === 'add-range') {
      if (body.start <= pht(Date.now()) || body.end <= body.start) {
        throw new Error('Choose a future start and a later end time.');
      }
      const start = Date.parse(body.start + ':00Z');
      const end = Date.parse(body.end + ':00Z');
      let added = 0;
      for (let time = start; time < end; time += 15 * 60_000) {
        const starts_at = new Date(time).toISOString().slice(0, 16);
        if (!practiceSchedule.slots.some(slot => slot.starts_at === starts_at)) {
          practiceSchedule.slots.push({ id: nextPracticeSlot++, starts_at, reserved: 0 });
          added++;
        }
      }
      practiceSchedule.slots.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      return { added, alreadyPublished: (end - start) / (15 * 60_000) - added };
    }
    if (path === '/slots' && body.action === 'add') {
      if (body.start <= pht(Date.now())) throw new Error('Choose a future time.');
      if (practiceSchedule.slots.some(slot => slot.starts_at === body.start)) throw new Error('That time is already published.');
      practiceSchedule.slots.push({ id: nextPracticeSlot++, starts_at: body.start, reserved: 0 });
      practiceSchedule.slots.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
      return;
    }
    if (path === '/slots' && body.action === 'remove') {
      practiceSchedule.slots = practiceSchedule.slots.filter(slot => slot.id !== body.id || slot.reserved);
      return;
    }
    if (path === '/decision') {
      const row = practiceSchedule.requests.find(request => request.id === body.id);
      if (!row) throw new Error('This sample request is unavailable.');
      const releaseTime = body.action === 'decline' || body.action === 'refer';
      if (releaseTime) {
        const slot = practiceSchedule.slots.find(item => item.starts_at === row.starts_at);
        if (slot) slot.reserved = 0;
      }
      if (body.action === 'refer') {
        practiceSchedule.requests = practiceSchedule.requests.filter(request => request.id !== row.id);
        return;
      }
      row.status = { accept: 'Accepted', decline: 'Declined', start: 'Ongoing', complete: 'Completed' }[body.action];
    }
  }

  async function api(path, body) {
    if (testing) return practiceApi(path, body);
    const response = await fetch('/api/scheduling' + path, body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : undefined);
    if (response.status === 401) {
      location.assign('/login.html');
      throw new Error('Please log in again.');
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Scheduling is temporarily unavailable.');
    return data;
  }

  function people(exclude) {
    return schedule.staff.filter(person => person.email !== exclude).map(person =>
      `<option value="${escapeText(person.email)}">${escapeText(person.name)}</option>`).join('');
  }

  function button(action, id, text) {
    return `<button type="button" class="btn light" data-decision="${action}" data-id="${id}">${text}</button>`;
  }

  function requestCard(row) {
    const person = schedule.staff.find(staff => staff.email === row.staff_email);
    const actions = schedule.staffMode ? {
      Pending: button('accept', row.id, 'Accept') + button('decline', row.id, 'Decline'),
      Accepted: button('start', row.id, 'Mark ongoing'),
      Ongoing: button('complete', row.id, 'Complete'),
    }[row.status] : ['Pending','Accepted'].includes(row.status) ? button('cancel', row.id, 'Cancel request') : '';
    const confirmed = row.starts_at && ['Accepted','Ongoing'].includes(row.status) && !testing;
    return `<article class="visit-card request-record" data-status="${escapeText(row.status)}"><div class="visit-heading"><h3>${escapeText(row.service)}</h3><span class="visit-status">${escapeText(row.status)}</span></div>
      <p>${row.kind === 'referral' ? 'Referral' : 'Appointment'} &middot; ${row.starts_at ? timeLabel(row.starts_at) : 'Time to be arranged'}</p>
      <p>${escapeText(schedule.staffMode ? row.student_email : person?.name || 'Guidance Center')}</p>
      <div class="workflow-actions">${actions || ''}
        ${confirmed ? button('calendar', row.id, 'Add to calendar') + button('copy-time', row.id, 'Copy time') : ''}</div>
      ${schedule.staffMode && ['Pending', 'Accepted'].includes(row.status) ? `<form class="workflow-form" data-refer-id="${row.id}">
        <div class="field"><label for="refer-${row.id}">Refer to another team member</label><select name="staff" id="refer-${row.id}" required><option value="">Select personnel</option>${people(row.staff_email)}</select></div>
        <button class="btn outline" type="submit">Send referral</button></form>` : ''}
    </article>`;
  }

  function staffTools() {
    return `<section class="panel staff-availability"><header class="staff-availability-header"><h2 class="section-title">Publish availability</h2>
      <p class="subtitle">Choose a date and any time range between 8:00 AM and 6:00 PM Philippine time. Students can book 15-minute slots within that range.</p></header>
      <form id="slot-form" class="workflow-form">
        <div class="visit-date-fields">
          <div class="field"><label for="slot-date">Date</label><input id="slot-date" name="date" type="date" min="${pht(Date.now()).slice(0,10)}" required></div>
          <div class="field"><label for="slot-start">Start time</label><select id="slot-start" name="start" required><option value="">Choose start</option>${givenTimes}</select></div>
          <div class="field"><label for="slot-end">End time</label><select id="slot-end" name="end" required><option value="">Choose end</option>${givenTimes}</select></div>
        </div>
        <button class="btn maroon" type="submit">Publish availability</button>
      </form>
      <div class="staff-slots-heading"><h3>Upcoming availability</h3><span>${schedule.slots.length} ${schedule.slots.length === 1 ? 'slot' : 'slots'}</span></div>
      ${schedule.slots.length ? schedule.slots.map(slot => `<div class="scheduling-slot"><span>${timeLabel(slot.starts_at)}</span>
        ${slot.reserved ? '<span class="staff-slot-reserved">Reserved</span>' : `<button type="button" class="btn outline" data-remove-slot="${slot.id}">Remove</button>`}</div>`).join('') : '<p class="empty">No published times yet.</p>'}
    </section>`;
  }

  function studentTools() {
    return `<section class="panel booking-panel booking-layout-panel"><header class="booking-panel-header"><h2 class="section-title">Book an appointment</h2>
      <p class="booking-intro">Choose a counselor, select a date and time, then send your request.</p></header>
      <form id="request-form" class="workflow-form booking-form">
        <fieldset class="booking-step booking-details"><legend><span class="booking-step-number" aria-hidden="true">1</span> Visit details</legend>
        <div class="field"><label for="request-kind">Request type</label><select name="kind" id="request-kind"><option value="appointment">Appointment</option><option value="referral">Self-referral</option></select></div>
        <div class="field"><label for="request-staff">Guidance personnel</label><select name="staff" id="request-staff" required><option value="">Select personnel</option>${people()}</select></div>
        <div class="field"><label for="request-service">Service</label><select name="service" id="request-service" required><option value="">Select a service</option>${services.map(service => `<option>${service}</option>`).join('')}</select></div>
        </fieldset>
        <fieldset class="booking-step" id="booking-time-step"><legend><span class="booking-step-number" aria-hidden="true">2</span> Select a date and time</legend>
        <div class="booking-availability-card"><p id="booking-availability" class="booking-hint" role="status">Choose guidance personnel to see published times.</p><button class="btn outline" id="booking-referral-option" type="button" hidden>Switch to self-referral</button></div>
        <div id="booking-picker" class="booking-picker" hidden>
          <div class="booking-month">
            <div class="booking-month-header">
              <button class="btn outline" type="button" data-booking-month="-1" aria-label="Previous month">&larr;</button>
              <strong id="booking-month-label" aria-live="polite"></strong>
              <button class="btn outline" type="button" data-booking-month="1" aria-label="Next month">&rarr;</button>
            </div>
            <div id="booking-days" class="booking-days"></div>
            <p class="booking-time-zone">Philippine time (UTC+8)</p>
          </div>
          <div class="booking-times">
            <h3 id="booking-date-label">Available times</h3>
            <div id="booking-times-list" class="booking-time-options"></div>
          </div>
        </div>
        </fieldset>
        <button class="btn appointment-primary" type="submit">Send request <span aria-hidden="true">&rarr;</span></button>
      </form>
    </section>`;
  }

  function filteredRequests(rows, filters) {
    return rows.filter(row => {
      const person = schedule.staff.find(staff => staff.email === row.staff_email);
      const text = [row.service,row.status,row.kind,row.student_email,person?.name].join(' ').toLowerCase();
      return (!filters.query || text.includes(filters.query.trim().toLowerCase())) &&
        (!filters.status || row.status === filters.status) &&
        (!filters.kind || row.kind === filters.kind) &&
        (!filters.date || row.starts_at?.startsWith(filters.date));
    }).sort((a,b) => filters.order === 'soonest'
      ? (a.starts_at || '9999').localeCompare(b.starts_at || '9999') || b.id - a.id
      : b.id - a.id);
  }

  function requestControls() {
    return `<div class="request-filters">
      <div class="field"><label for="request-query">Search requests</label><input type="search" id="request-query" data-request-filter="query" placeholder="Service or person" value="${escapeText(requestFilters.query)}"></div>
      <div class="field"><label for="request-status-filter">Status</label><select id="request-status-filter" data-request-filter="status"><option value="">All statuses</option>${requestStatuses.map(name => `<option ${requestFilters.status === name ? 'selected' : ''}>${name}</option>`).join('')}</select></div>
      <div class="field"><label for="request-kind-filter">Type</label><select id="request-kind-filter" data-request-filter="kind"><option value="">All types</option><option value="appointment" ${requestFilters.kind === 'appointment' ? 'selected' : ''}>Appointments</option><option value="referral" ${requestFilters.kind === 'referral' ? 'selected' : ''}>Referrals</option></select></div>
      <div class="field"><label for="request-date-filter">Scheduled date</label><input id="request-date-filter" type="date" data-request-filter="date" value="${escapeText(requestFilters.date)}"></div>
      <div class="field"><label for="request-order">Sort</label><select id="request-order" data-request-filter="order"><option value="newest">Newest request</option><option value="soonest" ${requestFilters.order === 'soonest' ? 'selected' : ''}>Scheduled time</option></select></div>
      <button class="btn outline" type="button" id="request-clear-filters">Clear filters</button>
    </div><p id="request-count" role="status"></p><div id="request-results"></div>`;
  }

  function drawRequests() {
    const rows = filteredRequests(schedule.requests, requestFilters);
    root.querySelector('#request-count').textContent = `${rows.length} of ${schedule.requests.length} requests`;
    root.querySelector('#request-results').innerHTML = rows.length ? rows.map(requestCard).join('') : '<p class="empty">No requests match these filters.</p>';
  }

  function scheduleHighlights() {
    const current = pht(Date.now());
    const next = schedule.requests.filter(row => row.status === 'Accepted' && row.starts_at > current)
      .sort((a,b) => a.starts_at.localeCompare(b.starts_at))[0];
    return `<section class="scheduling-highlights" aria-label="Scheduling summary">
      <div><span>Pending</span><strong>${schedule.requests.filter(row => row.status === 'Pending').length}</strong></div>
      <div><span>Ongoing</span><strong>${schedule.requests.filter(row => row.status === 'Ongoing').length}</strong></div>
      <div><span>Next accepted visit</span><strong>${next ? timeLabel(next.starts_at) : 'None yet'}</strong></div>
    </section>`;
  }

  function saveCalendar(row) {
    const utc = value => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g,'');
    const start = utc(row.starts_at + ':00+08:00');
    const stamp = utc(Date.now());
    const event = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//GuideTrack//Scheduling//EN',
      'BEGIN:VEVENT',`UID:guidetrack-${row.id}@guidetrack`,`DTSTAMP:${stamp}`,`DTSTART:${start}`,
      'SUMMARY:Guidance Center appointment','END:VEVENT','END:VCALENDAR',''].join('\r\n');
    const url = URL.createObjectURL(new Blob([event], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'guidetrack-appointment.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let liveMonth = pht(Date.now()).slice(0, 7);
  let liveDay = '';

  function liveCalendar() {
    const now = pht(Date.now());
    const ongoing = schedule.requests.filter(row => row.status === 'Ongoing');
    const upcoming = schedule.requests.filter(row => row.status === 'Accepted' && row.starts_at && row.starts_at >= now)
      .sort((a,b) => a.starts_at.localeCompare(b.starts_at));
    const monthRows = upcoming.filter(row => row.starts_at.startsWith(liveMonth));
    const first = dateFromKey(liveMonth + '-01');
    const last = new Date(first);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    const dates = new Set(monthRows.map(row => row.starts_at.slice(0,10)));
    const listed = liveDay ? monthRows.filter(row => row.starts_at.startsWith(liveDay)) : monthRows;
    const agenda = rows => rows.length ? rows.map(row => {
      const person = schedule.staff.find(item => item.email === row.staff_email);
      return `<article class="live-calendar-item"><strong>${escapeText(row.service)}</strong>
        <span>${row.starts_at ? timeLabel(row.starts_at) : 'Time not recorded'}</span>
        ${person ? `<span>${escapeText(person.name)}</span>` : ''}</article>`;
    }).join('') : '<p class="empty">No sessions to show.</p>';
    return `<div class="live-calendar-layout">
      <section class="panel"><h2 class="section-title">Ongoing sessions</h2>${agenda(ongoing)}</section>
      <section class="panel live-month-panel"><h2 class="section-title">Confirmed upcoming appointments</h2>
        <div class="booking-month-header">
          <button class="btn outline" type="button" data-live-month="-1" aria-label="Previous month" ${liveMonth <= now.slice(0,7) ? 'disabled' : ''}>&larr;</button>
          <strong aria-live="polite">${bookingMonthLabel.format(first)}</strong>
          <button class="btn outline" type="button" data-live-month="1" aria-label="Next month">&rarr;</button>
        </div>
        <div class="booking-days">
          ${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=>`<span class="booking-weekday">${day}</span>`).join('')}
          ${'<span></span>'.repeat(first.getUTCDay())}
          ${Array.from({length:last.getUTCDate()},(_, index)=>{
            const day = liveMonth + '-' + String(index + 1).padStart(2,'0');
            return `<button type="button" class="booking-day" data-live-day="${day}" aria-label="${bookingDateLabel.format(dateFromKey(day))}"
              aria-pressed="${liveDay === day}" ${dates.has(day) ? '' : 'disabled'}>${index + 1}</button>`;
          }).join('')}
        </div>
        <div class="live-agenda-heading"><h3>${liveDay ? bookingDateLabel.format(dateFromKey(liveDay)) : 'This month'}</h3>
          ${liveDay ? '<button type="button" class="btn outline" id="live-all-days">Show month</button>' : ''}</div>
        ${agenda(listed)}
      </section></div>`;
  }

  function draw() {
    root.querySelector('#staff-test-link').hidden = !schedule.staffTestAvailable;
    if (testing) {
      root.querySelector('#staff-test-link').hidden = false;
      root.querySelector('#staff-test-link').href = '/#appointments';
      root.querySelector('#staff-test-link').textContent = 'Back to appointments';
    }
    root.querySelector('#scheduling-title').textContent = testing ? 'Guidance Personnel test view' : schedule.staffMode ? 'Manage appointments' : 'Appointments';
    root.querySelector('#scheduling-intro').textContent = testing ? 'Practice with sample requests and availability. Changes reset when you reload and never reach the live schedule.' : schedule.staffMode ? 'Manage your availability and assigned appointments and referrals.' : 'Request a time or send a self-referral, then check its status here.';
    if (options.liveCalendar) {
      root.querySelector('#scheduling-title').textContent = 'Live calendar';
      root.querySelector('#scheduling-intro').textContent = 'See ongoing sessions and confirmed future appointments. Times are shown in Philippine time.';
      workspace.innerHTML = liveCalendar();
      return;
    }
    workspace.innerHTML = `${scheduleHighlights()}<div class="two-col scheduling-columns ${schedule.staffMode ? '' : 'student-booking-columns'}${schedule.staffMode ? ' staff-columns' : ''}">${schedule.staffMode ? staffTools() : studentTools()}
      <section class="panel request-history" id="my-requests"><h2 class="section-title">${schedule.staffMode ? 'Assigned requests' : 'My requests'}</h2>
      ${requestControls()}</section></div>`;
    drawRequests();
    if (!schedule.staffMode) {
      if (options.referral) root.querySelector('#request-kind').value = 'referral';
      const person = schedule.staff.find(item => item.email === options.staff);
      if (person) root.querySelector('#request-staff').value = person.email;
      resetBookingPicker();
    }
    if (!hasDrawn && options.requests) root.querySelector('#my-requests').scrollIntoView();
    hasDrawn = true;
  }

  const bookingDateLabel = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const bookingMonthLabel = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const bookingTimeLabel = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', timeStyle: 'short' });
  const dateFromKey = key => new Date(key + 'T00:00:00Z');

  function selectedStaffSlots() {
    const staff = root.querySelector('#request-staff').value;
    return schedule.slots.filter(slot => slot.staff_email === staff);
  }

  function resetBookingPicker() {
    const slots = selectedStaffSlots();
    bookingDate = slots[0]?.starts_at.slice(0, 10) || '';
    bookingMonth = bookingDate.slice(0, 7);
    drawBookingPicker();
  }

  function drawBookingPicker() {
    const referral = root.querySelector('#request-kind').value === 'referral';
    const timeStep = root.querySelector('#booking-time-step');
    timeStep.hidden = referral;
    timeStep.disabled = referral;
    const staff = root.querySelector('#request-staff').value;
    const slots = selectedStaffSlots();
    const picker = root.querySelector('#booking-picker');
    picker.hidden = !slots.length;
    root.querySelector('#request-form button[type=submit]').disabled = !referral;
    root.querySelector('#booking-referral-option').hidden = referral || !staff || Boolean(slots.length);
    root.querySelector('#booking-availability').textContent = slots.length
      ? 'Select a highlighted date, then choose a time. All times are Philippine time.'
      : staff ? 'No published times yet. Try another team member or check again later.'
      : 'Choose guidance personnel to see published times.';
    if (referral || !slots.length) return;

    const dates = new Set(slots.map(slot => slot.starts_at.slice(0, 10)));
    const first = dateFromKey(bookingMonth + '-01');
    const gridStart = new Date(first);
    gridStart.setUTCDate(1 - first.getUTCDay());
    root.querySelector('#booking-month-label').textContent = bookingMonthLabel.format(first);
    root.querySelector('[data-booking-month="-1"]').disabled = bookingMonth <= pht(Date.now()).slice(0, 7);
    root.querySelector('[data-booking-month="1"]').disabled = bookingMonth >= slots.at(-1).starts_at.slice(0, 7);
    root.querySelector('#booking-days').innerHTML =
      ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => `<span class="booking-weekday">${day}</span>`).join('') +
      Array.from({length: 42}, (_, index) => {
        const day = new Date(gridStart);
        day.setUTCDate(gridStart.getUTCDate() + index);
        const key = day.toISOString().slice(0, 10);
        if (!key.startsWith(bookingMonth)) return '<span></span>';
        return `<button type="button" class="booking-day" data-booking-date="${key}" aria-label="${bookingDateLabel.format(day)}"
          aria-pressed="${key === bookingDate}" ${dates.has(key) ? '' : 'disabled'}>${day.getUTCDate()}</button>`;
      }).join('');
    root.querySelector('#booking-date-label').textContent = bookingDate ? bookingDateLabel.format(dateFromKey(bookingDate)) : 'Available times';
    const times = slots.filter(slot => slot.starts_at.startsWith(bookingDate) && bookingDate);
    root.querySelector('#booking-times-list').innerHTML = times.length
      ? times.map(slot => `<label class="booking-time"><input type="radio" name="slot" value="${slot.id}" required><span>${bookingTimeLabel.format(new Date(slot.starts_at + ':00+08:00'))}</span></label>`).join('')
      : '<p class="booking-hint">Choose an available date on the calendar.</p>';
  }

  async function run(action, successText) {
    if (busy) return;
    busy = true;
    refresh.disabled = true;
    try {
      if (action) {
        const result = await action();
        message(typeof successText === 'function' ? successText(result) : successText);
      }
      schedule = await api('');
      draw();
    } catch (error) {
      message(error.message);
    } finally {
      busy = false;
      refresh.disabled = false;
    }
  }

  refresh.addEventListener('click', () => run());
  workspace.addEventListener('change', event => {
    if (['request-staff', 'request-kind'].includes(event.target.id)) resetBookingPicker();
    if (event.target.name === 'slot' && event.target.checked) {
      root.querySelector('#request-form button[type=submit]').disabled = false;
    }
    if (event.target.dataset.requestFilter && event.target.id !== 'request-query') {
      requestFilters[event.target.dataset.requestFilter] = event.target.value;
      drawRequests();
    }
  });
  workspace.addEventListener('input', event => {
    if (event.target.id !== 'request-query') return;
    requestFilters.query = event.target.value;
    drawRequests();
  });
  workspace.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    const values = Object.fromEntries(new FormData(form));
    if (form.id === 'slot-form') {
      if (values.end <= values.start) {
        message('Choose an end time later than the start time.');
        return;
      }
      run(() => api('/slots', { action: 'add-range', start: values.date + 'T' + values.start, end: values.date + 'T' + values.end }),
        ({ added, alreadyPublished }) => `${added} new ${added === 1 ? 'slot' : 'slots'} published.${alreadyPublished ? ' ' + alreadyPublished + ' already published.' : ''}`);
    } else if (form.id === 'request-form') {
      if (values.kind === 'appointment' && !values.slot) return;
      run(() => api('/request', { ...values, slot: Number(values.slot) }), 'Request sent.');
    } else if (form.dataset.referId) {
      run(() => api('/decision', { action: 'refer', id: Number(form.dataset.referId), staff: values.staff }), 'Referral sent to the selected team member.');
    }
  });
  workspace.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (options.liveCalendar) {
      if (button.dataset.liveMonth) {
        const month = dateFromKey(liveMonth + '-01');
        month.setUTCMonth(month.getUTCMonth() + Number(button.dataset.liveMonth));
        liveMonth = month.toISOString().slice(0,7);
        liveDay = '';
      } else if (button.dataset.liveDay) liveDay = button.dataset.liveDay;
      else if (button.id === 'live-all-days') liveDay = '';
      else return;
      workspace.innerHTML = liveCalendar();
      const focus = button.dataset.liveMonth ? `[data-live-month="${button.dataset.liveMonth}"]`
        : button.dataset.liveDay ? `[data-live-day="${button.dataset.liveDay}"]` : '[data-live-month="1"]';
      workspace.querySelector(focus)?.focus();
      return;
    }
    if (button.id === 'booking-referral-option') {
      const kind = root.querySelector('#request-kind');
      kind.value = 'referral';
      resetBookingPicker();
      root.querySelector('#request-service').focus();
      return;
    }
    if (button.dataset.bookingMonth) {
      const month = dateFromKey(bookingMonth + '-01');
      month.setUTCMonth(month.getUTCMonth() + Number(button.dataset.bookingMonth));
      bookingMonth = month.toISOString().slice(0, 7);
      bookingDate = '';
      drawBookingPicker();
      return;
    }
    if (button.dataset.bookingDate) {
      bookingDate = button.dataset.bookingDate;
      drawBookingPicker();
      root.querySelector(`[data-booking-date="${bookingDate}"]`)?.focus();
      return;
    }
    if (button.dataset.removeSlot) run(() => api('/slots', { action: 'remove', id: Number(button.dataset.removeSlot) }), 'Availability removed.');
    if (button.id === 'request-clear-filters') {
      Object.assign(requestFilters, { query: '', status: '', kind: '', date: '', order: 'newest' });
      workspace.querySelectorAll('[data-request-filter]').forEach(input => { input.value = requestFilters[input.dataset.requestFilter]; });
      drawRequests();
    }
    if (!button.dataset.decision) return;
    const id = Number(button.dataset.id);
    const row = schedule.requests.find(request => request.id === id);
    if (button.dataset.decision === 'cancel') {
      if (confirm('Cancel this guidance request?')) run(() => api('/cancel', {id}), 'Request cancelled.');
    } else if (button.dataset.decision === 'calendar' && row?.starts_at) {
      saveCalendar(row);
    } else if (button.dataset.decision === 'copy-time' && row?.starts_at) {
      try { await navigator.clipboard.writeText(timeLabel(row.starts_at)); message('Appointment time copied.'); }
      catch { message('Could not copy. You can select the appointment time from the request.'); }
    } else run(() => api('/decision', { action: button.dataset.decision, id }), 'Request updated.');
  });

  run();
  if (options.liveCalendar) {
    const update = setInterval(async () => {
      if (!root.isConnected) return clearInterval(update);
      if (busy) return;
      try {
        const current = await api('');
        if (!root.isConnected || busy || !schedule) return;
        if (JSON.stringify(current.requests) !== JSON.stringify(schedule.requests)) {
          if (workspace.contains(document.activeElement)) return;
          schedule = current;
          workspace.innerHTML = liveCalendar();
        }
      } catch {
        // Keep the latest visible schedule available if the refresh fails.
      }
    }, 30_000);
  }
}

if (location.pathname === '/staff-test') {
  mountScheduling(document, { testing: true });
} else if (location.pathname === '/scheduling.html') {
  const params = new URLSearchParams(location.search);
  const staff = {
    'clarissa.cardino@perpetualdalta.edu.ph': 'cardino',
    'annegelyn.vanguardia@perpetualdalta.edu.ph': 'vanguardia',
    'alodia.endrinal@perpetualdalta.edu.ph': 'endrinal',
    'briannickie.guevarra@perpetualdalta.edu.ph': 'guevarra',
  }[params.get('staff')];
  const target = location.hash === '#my-requests' ? 'requests' : params.get('request') === 'referral' ? 'referral' : staff;
  location.replace('/#appointments' + (target ? '/' + target : ''));
}
