import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, CalendarDays, Camera, Check, ChevronRight, ClipboardList, Clock3, FileImage, FileText, HeartPulse, Languages, MapPin, MessageCircle, Pill, Plus, ShieldCheck, Stethoscope, Thermometer, Video, X } from 'lucide-react';

const modules = [
  { id: 'overview', label: 'Dashboard', icon: Activity, description: 'Your health overview' },
  { id: 'check', label: 'Symptom & Risk Checker', icon: Thermometer, description: 'Get general next-step guidance' },
  { id: 'mcq', label: 'Quick Symptom MCQ', icon: ClipboardList, description: 'A short symptom check-in' },
  { id: 'tracker', label: 'Health Tracker', icon: HeartPulse, description: 'Log temperature and symptoms' },
  { id: 'emergency', label: 'Emergency Guide', icon: AlertTriangle, description: 'Review urgent warning signs' },
  { id: 'screen', label: 'Image Screening', icon: FileImage, description: 'Upload a cell crop for screening' },
  { id: 'labs', label: 'Labs & Clinics Map', icon: MapPin, description: 'Search nearby care on OpenStreetMap' },
  { id: 'appointments', label: 'Appointment Booking', icon: CalendarDays, description: 'Request a clinic appointment' },
  { id: 'reports', label: 'Reports & PDF', icon: FileText, description: 'View or print your report summary' },
  { id: 'reminders', label: 'Medication Reminders', icon: Clock3, description: 'Save medication and follow-up reminders' },
  { id: 'video', label: 'Doctor Video Call', icon: Video, description: 'Prepare for a clinician consultation' },
];

const copy = {
  English: { welcome: 'Your health overview', note: 'A clear next step, at your pace.' },
  हिन्दी: { welcome: 'आपका स्वास्थ्य डैशबोर्ड', note: 'आपकी गति से अगला सही कदम।' },
  मराठी: { welcome: 'तुमचा आरोग्य डॅशबोर्ड', note: 'तुमच्या गतीने पुढचे योग्य पाऊल.' },
};

function readStore(key, fallback = []) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch { return fallback; }
}

export default function Dashboard({ account, section = 'overview', navigate, logout, openChat, openCheck, openScreen, openLabs, openLogin }) {
  const patientStoreKey = account?.id || account?.email || 'local';
  const screeningStoreKey = `parasight_screen_history_${patientStoreKey}`;
  const [language, setLanguage] = useState(() => localStorage.getItem('parasight_language') || 'English');
  const [entries, setEntries] = useState(() => readStore(`parasight_tracker_${patientStoreKey}`));
  const [reminders, setReminders] = useState(() => readStore(`parasight_reminders_${patientStoreKey}`));
  const [appointments, setAppointments] = useState(() => readStore(`parasight_appointments_${patientStoreKey}`));
  const [mcqAnswer, setMcqAnswer] = useState('');
  const [mcqDone, setMcqDone] = useState(false);
  const [cameraStream, setCameraStream] = useState(null);
  const [cameraMessage, setCameraMessage] = useState('Live calls require a secure doctor signaling service, which is not connected yet.');
  const [toast, setToast] = useState('');
  const [geo, setGeo] = useState(null);
  const [place, setPlace] = useState('');
  const t = copy[language] || copy.English;
  const current = modules.find(item => item.id === section) || modules[0];

  useEffect(() => { localStorage.setItem('parasight_language', language); }, [language]);
  useEffect(() => { localStorage.setItem(`parasight_tracker_${patientStoreKey}`, JSON.stringify(entries)); }, [entries, patientStoreKey]);
  useEffect(() => { localStorage.setItem(`parasight_reminders_${patientStoreKey}`, JSON.stringify(reminders)); }, [reminders, patientStoreKey]);
  useEffect(() => { localStorage.setItem(`parasight_appointments_${patientStoreKey}`, JSON.stringify(appointments)); }, [appointments, patientStoreKey]);
  useEffect(() => () => cameraStream?.getTracks().forEach(track => track.stop()), [cameraStream]);

  function saveEntry(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setEntries([{ ...data, id: crypto.randomUUID(), createdAt: new Date().toISOString() }, ...entries].slice(0, 30));
    event.currentTarget.reset();
    setToast('Entry saved on this device.');
    setTimeout(() => setToast(''), 2500);
  }

  function saveReminder(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setReminders([{ ...data, id: crypto.randomUUID() }, ...reminders]);
    event.currentTarget.reset();
  }

  function saveAppointment(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setAppointments([{ ...data, id: crypto.randomUUID(), state: 'Local request' }, ...appointments]);
    event.currentTarget.reset();
    setToast('Request saved on this device. Contact the clinic to confirm availability.');
    setTimeout(() => setToast(''), 3500);
  }

  async function previewCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setCameraStream(stream);
      setCameraMessage('Camera and microphone are available on this device. This is only a local preview; no doctor is connected.');
    } catch {
      setCameraMessage('Camera access was unavailable. Allow camera and microphone permissions in your browser to preview them.');
    }
  }

  function stopCamera() {
    cameraStream?.getTracks().forEach(track => track.stop());
    setCameraStream(null);
    setCameraMessage('Local camera preview stopped. Live calls require a secure doctor signaling service.');
  }

  function locate() {
    if (!navigator.geolocation) { setToast('Location is not available in this browser.'); return; }
    navigator.geolocation.getCurrentPosition(position => setGeo({ lat: position.coords.latitude, lon: position.coords.longitude }), () => setToast('Location permission was not granted. Search by area instead.'), { timeout: 10000 });
  }

  function report() {
    const summary = readStore(screeningStoreKey);
    if (!summary.length) { setToast('No screening report is saved in this browser yet.'); setTimeout(() => setToast(''), 3000); return; }
    window.print();
  }

  function MainContent() {
    if (section === 'tracker') return <section className="portal-content"><PageHeading title="Health tracker" detail="Log how you feel over time. Entries stay in this browser on this device."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveEntry}><h2>Add today’s check-in</h2><label>Date<input type="date" name="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label><label>Temperature (°C)<input type="number" name="temperature" min="32" max="43" step="0.1" placeholder="37.0" required/></label><label>Symptoms<textarea name="symptoms" placeholder="Fever, chills, or how you feel" rows="3"/></label><label>Medication taken?<select name="medication" defaultValue="not-applicable"><option value="not-applicable">Not applicable</option><option value="yes">Yes</option><option value="no">No</option></select></label><button className="button-primary"><Plus size={16}/> Save check-in</button></form><div className="portal-card"><h2>Recent entries</h2>{entries.length ? <div className="tracker-list">{entries.map(entry => <article key={entry.id}><span className="tracker-date">{entry.date}</span><b>{entry.temperature}°C</b><span>{entry.symptoms || 'No symptoms noted'}</span><small>Medication: {entry.medication === 'yes' ? 'taken' : entry.medication === 'no' ? 'missed' : 'not applicable'}</small></article>)}</div> : <EmptyState text="No check-ins yet. Your first entry will appear here."/>}</div></div><p className="portal-privacy"><ShieldCheck size={15}/> This prototype stores tracker entries only in your browser. It does not sync between devices.</p></section>;

    if (section === 'mcq') return <section className="portal-content"><PageHeading title="Quick symptom check" detail="A short self-check to help you decide whether to use the full checker or contact a clinician. This is not a diagnosis."/><div className="portal-card mcq-card"><span className="section-kicker">60-SECOND CHECK-IN</span><h2>Are you feeling feverish or unusually hot today?</h2><div className="mcq-options">{['Yes', 'No', 'Not sure'].map(answer => <button className={mcqAnswer === answer ? 'selected' : ''} key={answer} onClick={() => { setMcqAnswer(answer); setMcqDone(false); }}>{answer}</button>)}</div>{mcqAnswer && <button className="button-primary" onClick={() => setMcqDone(true)}>See next step <ArrowRight size={16}/></button>}{mcqDone && <div className="inline-guidance"><b>{mcqAnswer === 'Yes' ? 'Consider a full symptom check and contact a qualified health professional.' : 'If you remain concerned or symptoms develop, use the full symptom checker or seek clinical advice.'}</b><p>This short check cannot assess malaria or rule out an illness.</p><button className="button-text" onClick={openCheck}>Open full Symptom & Risk Checker <ArrowRight size={15}/></button></div>}</div></section>;

    if (section === 'emergency') return <section className="portal-content"><PageHeading title="Red-flag & emergency guide" detail="If someone has any of these warning signs, seek emergency care now. Do not wait for an online check."/><div className="urgent-banner"><AlertTriangle size={20}/><div><b>Emergency warning signs</b><span>Contact your local emergency service or go to the nearest emergency department.</span></div></div><div className="portal-card emergency-list">{['Difficulty breathing', 'Seizure or fainting', 'Confusion or hard to wake', 'Repeated vomiting or unable to keep fluids down', 'Severe weakness or rapidly worsening condition'].map((item, index) => <div key={item}><span>0{index + 1}</span><b>{item}</b><Check size={17}/></div>)}</div><button className="button-primary" onClick={openLabs}>Find nearby clinics <MapPin size={16}/></button><p className="portal-privacy">This guide does not replace emergency services or clinical advice.</p></section>;

    if (section === 'reminders') return <section className="portal-content"><PageHeading title="Medication & follow-up reminders" detail="Save a medication or follow-up reminder on this device. This prototype does not send scheduled notifications or messages."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveReminder}><h2>Set a reminder</h2><label>Reminder title<input name="title" placeholder="Follow-up test" required/></label><label>Date and time<input type="datetime-local" name="time" min={new Date().toISOString().slice(0, 16)} required/></label><label>Type<select name="kind"><option>Medication</option><option>Follow-up test</option><option>Appointment</option></select></label><button className="button-primary"><Plus size={16}/> Add reminder</button></form><div className="portal-card"><h2>Upcoming reminders</h2>{reminders.length ? <div className="reminder-list">{reminders.map(item => <article key={item.id}><span className="quick-icon green-bg"><Pill size={18}/></span><div><b>{item.title}</b><small>{item.kind} · {new Date(item.time).toLocaleString()}</small></div><button aria-label={`Remove ${item.title}`} onClick={() => setReminders(reminders.filter(reminder => reminder.id !== item.id))}><X size={16}/></button></article>)}</div> : <EmptyState text="No reminders added yet."/>}</div></div></section>;

    if (section === 'reports') { const latest = readStore(screeningStoreKey)[0]; return <section className="portal-content"><PageHeading title="Reports & PDF" detail="PDF export is available for a screening result kept in this browser. A signed QR verification service and clinician sign-off have not been connected."/><div className="portal-card report-card"><div className="report-icon"><FileText size={23}/></div><div><span className="section-kicker">SCREENING REPORT</span><h2>{latest ? 'Latest image screening summary' : 'No screening report yet'}</h2><p>{latest ? `${latest.result === 'possible_parasites_detected' ? 'Possible parasites flagged' : 'No parasites flagged'} · ${Math.round((latest.confidence || 0) * 100)}% model confidence · ${new Date(latest.createdAt).toLocaleString()}` : 'Run an image screening to create a local report summary.'}</p></div><button className="button-primary" onClick={report} disabled={!latest}>Save as PDF <ArrowRight size={16}/></button></div><div className="portal-card"><h2>QR verification</h2><p className="portal-muted">A QR verifier requires a server-signed report record. This project does not yet have that verification backend, so this page will not claim that a report is verified.</p></div></section>; }

    if (section === 'video') return <section className="portal-content"><PageHeading title="Doctor video consultation" detail="A secure consultation needs a booked clinician and a private WebSocket signaling service. Signaling is not connected yet."/><div className="video-layout"><div className="portal-card video-card"><div className="video-preview">{cameraStream ? <video ref={element => { if (element && element.srcObject !== cameraStream) element.srcObject = cameraStream; }} autoPlay muted playsInline/> : <span><Video size={35}/><b>Camera preview</b><small>No call is in progress</small></span>}</div><p className="portal-muted">{cameraMessage}</p><div className="video-actions">{cameraStream ? <button className="button-text" onClick={stopCamera}>Stop preview <X size={15}/></button> : <button className="button-primary" onClick={previewCamera}><Camera size={16}/> Check camera</button>}</div></div><div className="portal-card"><span className="section-kicker">CALL SETUP</span><h2>What is needed</h2><ul className="setup-list"><li>Appointment with a verified doctor</li><li>Private call room authorization</li><li>WebSocket signaling plus WebRTC media</li><li>TURN relay for restricted networks</li></ul><button className="button-text" onClick={() => navigate('appointments')}>Find appointment options <ArrowRight size={15}/></button></div></div></section>;

    if (section === 'appointments') return <section className="portal-content"><PageHeading title="Appointment requests" detail="Choose a clinic and preferred visit time. This prototype saves requests in this browser only; the clinic has not received or confirmed them."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveAppointment}><h2>Request a visit</h2><label>Clinic or laboratory<input name="clinic" placeholder="Enter the clinic name" required/></label><label>Preferred date<input type="date" name="date" min={new Date().toISOString().slice(0, 10)} required/></label><label>Preferred time<select name="slot" defaultValue="" required><option value="" disabled>Choose a time window</option><option>Morning</option><option>Afternoon</option><option>Evening</option></select></label><label>Visit reason<input name="reason" placeholder="Testing or follow-up" required/></label><button className="button-primary"><CalendarDays size={16}/> Save request</button><small>Contact the clinic directly to confirm an available slot.</small></form><div className="portal-card"><h2>Saved requests</h2>{appointments.length ? <div className="reminder-list">{appointments.map(item => <article key={item.id}><span className="quick-icon green-bg"><CalendarDays size={18}/></span><div><b>{item.clinic}</b><small>{item.date} · {item.slot} · {item.reason}</small></div><button aria-label={`Remove request for ${item.clinic}`} onClick={() => setAppointments(appointments.filter(appointment => appointment.id !== item.id))}><X size={16}/></button></article>)}</div> : <EmptyState text="Appointment requests saved here will appear in this list."/>}</div></div><div className="portal-card map-search-actions"><button className="button-primary" onClick={openLabs}>Find a clinic <MapPin size={15}/></button></div></section>;

    if (section === 'labs') return <section className="portal-content"><PageHeading title="Nearby labs & clinics" detail="Search by area, or share your approximate location with OpenStreetMap to center the map."/><div className="portal-card map-search"><form onSubmit={event => { event.preventDefault(); const query = place || (geo ? `${geo.lat},${geo.lon}` : 'clinics near me'); window.open(`https://www.openstreetmap.org/search?query=${encodeURIComponent(query + ' clinics labs')}`, '_blank', 'noopener,noreferrer'); }}><label>Search by city or area<input value={place} onChange={event => setPlace(event.target.value)} placeholder="Area, city, or postal code"/></label><button className="button-primary" type="submit">Search map <MapPin size={15}/></button><button type="button" className="button-secondary" onClick={locate}>Share location with OpenStreetMap</button></form>{geo && <p className="portal-privacy">Approximate location shared: {geo.lat.toFixed(3)}, {geo.lon.toFixed(3)}</p>}<p className="portal-muted">Check clinic services, hours, and availability directly before travelling.</p>{geo && <iframe className="clinic-map-frame" title="OpenStreetMap map centered on your location" src={`https://www.openstreetmap.org/export/embed.html?bbox=${geo.lon - 0.03}%2C${geo.lat - 0.02}%2C${geo.lon + 0.03}%2C${geo.lat + 0.02}&layer=mapnik&marker=${geo.lat}%2C${geo.lon}`}/>}</div><div className="map-search-actions"><button className="button-primary" onClick={() => navigate('appointments')}>Request an appointment <CalendarDays size={15}/></button><span>OpenStreetMap listings may be incomplete. Confirm services with the facility.</span></div></section>;

    return <section className="portal-content"><div className="portal-welcome"><div><span className="section-kicker">PARASIGHT AI · PATIENT SPACE</span><h1>{t.welcome},<br/><em>{account?.name || 'there'}.</em></h1><p>{t.note}</p></div><label className="language-select"><Languages size={16}/><select value={language} onChange={event => setLanguage(event.target.value)} aria-label="Language"><option>English</option><option>हिन्दी</option><option>मराठी</option></select></label></div><div className="overview-metrics"><article><span>Health logs</span><b>{entries.length}</b><small>saved in this browser</small></article><article><span>Appointment requests</span><b>{appointments.length}</b><small>saved on this device</small></article><article><span>Image screenings</span><b>{readStore(screeningStoreKey).length}</b><small>current browser only</small></article><article><span>Reminders</span><b>{reminders.length}</b><small>on this device</small></article></div><div className="overview-heading"><div><span className="section-kicker">YOUR TOOLS</span><h2>Choose your next step</h2></div><button className="button-text" onClick={openChat}>Ask the care guide <MessageCircle size={15}/></button></div><div className="module-grid">{modules.filter(item => item.id !== 'overview').map((item, index) => {const Icon = item.icon; return <button className={`module-card module-tone-${index % 4}`} key={item.id} onClick={() => item.id === 'check' ? openCheck() : item.id === 'screen' ? openScreen() : item.id === 'labs' ? openLabs() : navigate(item.id)}><span className="module-icon"><Icon size={19}/></span><span className="module-text"><b>{item.label}</b><small>{item.description}</small></span><ChevronRight size={17}/></button>;})}</div><div className="overview-lower"><article className="portal-card"><div className="overview-heading"><div><span className="section-kicker">WELLBEING SNAPSHOT</span><h2>Temperature log</h2></div><button className="button-text" onClick={() => navigate('tracker')}>Add an entry <Plus size={15}/></button></div>{entries.length ? <div className="mini-chart" role="img" aria-label="Recent temperature log chart">{entries.slice(0, 7).reverse().map(entry => <div key={entry.id}><span style={{ height: `${Math.min(100, Math.max(18, (Number(entry.temperature) - 34) * 12))}%` }}/><small>{entry.date.slice(5)}</small></div>)}</div> : <EmptyState text="Your temperature and symptom trend will appear after you log a check-in."/>}</article><article className="portal-card emergency-compact"><AlertTriangle size={19}/><span className="section-kicker">SAFETY FIRST</span><h2>Know when to seek urgent care.</h2><p>Breathing difficulty, seizure, confusion, or repeated vomiting need immediate medical attention.</p><button className="button-text" onClick={() => navigate('emergency')}>View emergency guide <ArrowRight size={15}/></button></article></div><p className="portal-disclaimer"><ShieldCheck size={15}/> Screening and symptom guidance are not diagnoses. Confirm concerns with a qualified clinician and an approved lab test.</p></section>;
  }

  return <main className="patient-portal"><aside className="portal-sidebar"><button className="portal-brand" onClick={() => navigate('overview')}><span><Activity size={18}/></span><b>ParaSight <i>AI</i></b></button><div className="portal-nav-label">{account ? 'PATIENT MENU' : 'PUBLIC TOOLS'}</div><nav>{modules.filter(item => account || item.id === 'labs').map(item => { const Icon = item.icon; const active = current.id === item.id; return <button key={item.id} className={active ? 'active' : ''} onClick={() => item.id === 'check' ? openCheck() : item.id === 'screen' ? openScreen() : item.id === 'labs' ? openLabs() : navigate(item.id)}><Icon size={17}/><span>{item.label}</span></button>; })}{account && <button onClick={openChat}><MessageCircle size={17}/><span>Health chatbot</span></button>}</nav>{account ? <div className="portal-sidebar-bottom"><span className="portal-user-initial">{(account.name || 'P').slice(0, 1).toUpperCase()}</span><div><b>{account.name}</b><small>{account.email}</small></div><button aria-label="Sign out" onClick={logout}><ArrowRight size={16}/></button></div> : <button className="portal-login-link" onClick={openLogin}>Sign in to save your health records <ArrowRight size={14}/></button>}</aside><div className="portal-main"><header className="portal-topbar"><div><span className="portal-mobile-brand">ParaSight AI</span><span className="breadcrumb-label">{account ? 'Patient space' : 'Care tools'} <ChevronRight size={13}/> {current.label}</span></div><div className="portal-top-actions"><button onClick={account ? openChat : openLogin}>{account ? <><MessageCircle size={16}/> Ask care guide</> : 'Sign in'} </button>{account && <button className="portal-avatar" onClick={logout} title="Sign out">{(account.name || 'P').slice(0, 1).toUpperCase()}</button>}</div></header><MainContent/>{toast && <div className="portal-toast" role="status">{toast}</div>}</div></main>;
}

function PageHeading({ title, detail }) { return <header className="portal-page-heading"><span className="section-kicker">PATIENT TOOLS</span><h1>{title}</h1><p>{detail}</p></header>; }
function EmptyState({ text }) { return <div className="portal-empty"><HeartPulse size={21}/><span>{text}</span></div>; }
