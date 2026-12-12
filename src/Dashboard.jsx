import React, { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, CalendarDays, Camera, Check, ChevronRight, ClipboardList, Clock3, FileImage, FileText, HeartPulse, Languages, MapPin, MessageCircle, Pill, Plus, ShieldCheck, Stethoscope, Thermometer, Video, X } from 'lucide-react';
import ClinicFinder from './ClinicFinder.jsx';
import { QRCodeSVG } from 'qrcode.react';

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
  हिन्दी: { welcome: 'आपका स्वास्थ्य डैशबोर्ड', note: 'आपकी गति से अगला सही कदम।', labels: { overview: 'डैशबोर्ड', check: 'लक्षण और जोखिम जांच', mcq: 'त्वरित लक्षण प्रश्न', tracker: 'स्वास्थ्य ट्रैकर', emergency: 'आपातकालीन मार्गदर्शिका', screen: 'छवि स्क्रीनिंग', labs: 'जांच केंद्र और क्लिनिक', appointments: 'अपॉइंटमेंट अनुरोध', reports: 'रिपोर्ट और PDF', reminders: 'दवा अनुस्मारक', video: 'डॉक्टर वीडियो कॉल' } },
  मराठी: { welcome: 'तुमचा आरोग्य डॅशबोर्ड', note: 'तुमच्या गतीने पुढचे योग्य पाऊल.', labels: { overview: 'डॅशबोर्ड', check: 'लक्षणे आणि जोखीम तपासणी', mcq: 'जलद लक्षण प्रश्न', tracker: 'आरोग्य ट्रॅकर', emergency: 'आपत्कालीन मार्गदर्शक', screen: 'प्रतिमा तपासणी', labs: 'तपासणी केंद्रे आणि क्लिनिक', appointments: 'भेटीची विनंती', reports: 'अहवाल आणि PDF', reminders: 'औषध स्मरणपत्रे', video: 'डॉक्टर व्हिडिओ कॉल' } },
};

function readStore(key, fallback = []) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch { return fallback; }
}

export default function Dashboard({ account, section = 'overview', navigate, logout, openChat, openCheck, openScreen, openLabs, openLogin, onBookClinic, onRequestAppointment }) {
  const patientStoreKey = account?.id || account?.email || 'local';
  const screeningStoreKey = `parasight_screen_history_${patientStoreKey}`;
  const [language, setLanguage] = useState(() => localStorage.getItem('parasight_language') || 'English');
  const [entries, setEntries] = useState(() => readStore(`parasight_tracker_${patientStoreKey}`));
  const [reminders, setReminders] = useState(() => readStore(`parasight_reminders_${patientStoreKey}`));
  const [appointments, setAppointments] = useState(() => readStore(`parasight_appointments_${patientStoreKey}`));
  const [mcqAnswers, setMcqAnswers] = useState({});
  const [mcqDone, setMcqDone] = useState(false);
  const [cameraStream, setCameraStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [cameraMessage, setCameraMessage] = useState('Create a private invite link to start a peer-to-peer call.');
  const [roomId, setRoomId] = useState(() => new URLSearchParams(window.location.search).get('call') || '');
  const [callRole, setCallRole] = useState(() => new URLSearchParams(window.location.search).get('role') === 'doctor' ? 'doctor' : 'patient');
  const [inviteUrl, setInviteUrl] = useState('');
  const peerRef = useRef(null);
  const socketRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const [toast, setToast] = useState('');
  const t = copy[language] || copy.English;
  const moduleLabel = item => t.labels?.[item.id] || item.label;
  const current = modules.find(item => item.id === section) || modules[0];

  useEffect(() => { localStorage.setItem('parasight_language', language); }, [language]);
  useEffect(() => { localStorage.setItem(`parasight_tracker_${patientStoreKey}`, JSON.stringify(entries)); }, [entries, patientStoreKey]);
  useEffect(() => { localStorage.setItem(`parasight_reminders_${patientStoreKey}`, JSON.stringify(reminders)); }, [reminders, patientStoreKey]);
  useEffect(() => { localStorage.setItem(`parasight_appointments_${patientStoreKey}`, JSON.stringify(appointments)); }, [appointments, patientStoreKey]);
  useEffect(() => () => cameraStream?.getTracks().forEach(track => track.stop()), [cameraStream]);
  useEffect(() => () => { socketRef.current?.close(); peerRef.current?.close(); }, []);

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

  async function saveAppointment(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const request = { ...data, id: crypto.randomUUID(), state: 'Request saved' };
    setAppointments([request, ...appointments]);
    event.currentTarget.reset();
    try {
      const emailed = await onRequestAppointment?.(data);
      setAppointments(items => items.map(item => item.id === request.id ? { ...item, state: emailed ? 'Sent for clinic confirmation' : 'Saved on this device' } : item));
      setToast(emailed ? 'Request sent for clinic confirmation. Your time is not booked until the clinic confirms.' : 'Saved on this device. Email booking is not configured; contact the clinic directly.');
    } catch {
      setAppointments(items => items.map(item => item.id === request.id ? { ...item, state: 'Saved on this device' } : item));
      setToast('Saved on this device, but the email request could not be sent. Contact the clinic directly.');
    }
    setTimeout(() => setToast(''), 5000);
  }

  function createCallRoom() {
    const nextRoom = crypto.randomUUID();
    setRoomId(nextRoom);
    setCallRole('patient');
    setInviteUrl(`${window.location.origin}/?call=${nextRoom}&role=doctor`);
    setCameraMessage('Invite link created. Share it only with the clinician you expect to join.');
  }

  async function startVideoCall() {
    if (!roomId) { setCameraMessage('Create a clinician invite link first.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      const socket = new WebSocket(`wss://parasight-ai-model.onrender.com/signal/${encodeURIComponent(roomId)}`);
      const candidatesToSend = [];
      peerRef.current = peer;
      socketRef.current = socket;
      pendingCandidatesRef.current = [];
      setCameraStream(stream);
      stream.getTracks().forEach(track => peer.addTrack(track, stream));
      peer.ontrack = event => setRemoteStream(event.streams[0]);
      peer.onicecandidate = event => { if (!event.candidate) return; const message = JSON.stringify({ type: 'ice-candidate', candidate: event.candidate }); if (socket.readyState === WebSocket.OPEN) socket.send(message); else candidatesToSend.push(message); };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'connected') setCameraMessage('Call connected. The clinician identity is not verified by ParaSight AI.');
        if (peer.connectionState === 'failed') setCameraMessage('A direct connection failed. This demo has no TURN relay; try another network.');
      };
      socket.onopen = () => { for (const candidate of candidatesToSend.splice(0)) socket.send(candidate); setCameraMessage(callRole === 'doctor' ? 'Invite room joined. Waiting for the patient to connect…' : 'Call room ready. Waiting for the invited clinician…'); };
      socket.onerror = () => setCameraMessage('Could not connect to the call signaling service. The Render service may be starting; try again shortly.');
      socket.onclose = () => { if (peerRef.current === peer && peer.connectionState !== 'connected') setCameraMessage('Call signaling disconnected.'); };
      socket.onmessage = async event => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'peer-joined' && callRole === 'patient' && !peer.remoteDescription) {
            await peer.setLocalDescription(await peer.createOffer());
            socket.send(JSON.stringify({ type: 'offer', description: peer.localDescription }));
          } else if (message.type === 'offer') {
            await peer.setRemoteDescription(new RTCSessionDescription(message.description));
            for (const candidate of pendingCandidatesRef.current) await peer.addIceCandidate(candidate);
            pendingCandidatesRef.current = [];
            await peer.setLocalDescription(await peer.createAnswer());
            socket.send(JSON.stringify({ type: 'answer', description: peer.localDescription }));
          } else if (message.type === 'answer') {
            await peer.setRemoteDescription(new RTCSessionDescription(message.description));
            for (const candidate of pendingCandidatesRef.current) await peer.addIceCandidate(candidate);
            pendingCandidatesRef.current = [];
          } else if (message.type === 'ice-candidate') {
            const candidate = new RTCIceCandidate(message.candidate);
            if (peer.remoteDescription) await peer.addIceCandidate(candidate);
            else pendingCandidatesRef.current.push(candidate);
          } else if (message.type === 'peer-left') {
            setRemoteStream(null);
            setCameraMessage('The other participant left the call.');
          }
        } catch {
          setCameraMessage('The call could not complete WebRTC setup. Check your camera and network, then try again.');
        }
      };
    } catch {
      setCameraMessage('Camera or microphone access was unavailable. Allow both permissions to join a call.');
    }
  }

  function copyInvite() {
    if (!inviteUrl) return;
    navigator.clipboard?.writeText(inviteUrl).then(() => setCameraMessage('Invite link copied. Share it privately with the clinician.')).catch(() => setCameraMessage('Copy the invite link from the field above and share it privately.'));
  }

  function stopCamera() {
    if (socketRef.current?.readyState === WebSocket.OPEN) socketRef.current.send(JSON.stringify({ type: 'hangup' }));
    socketRef.current?.close();
    peerRef.current?.close();
    socketRef.current = null;
    peerRef.current = null;
    cameraStream?.getTracks().forEach(track => track.stop());
    setCameraStream(null);
    setRemoteStream(null);
    setCameraMessage('Call ended. Invite links are accessible to anyone who has them.');
  }

  function report() {
    const summary = readStore(screeningStoreKey);
    if (!summary.length) { setToast('No screening report is saved in this browser yet.'); setTimeout(() => setToast(''), 3000); return; }
    window.print();
  }

  function MainContent() {
    if (section === 'tracker') return <section className="portal-content"><PageHeading title="Health tracker" detail="Log how you feel over time. Entries stay in this browser on this device."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveEntry}><h2>Add today’s check-in</h2><label>Date<input type="date" name="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label><label>Temperature (°C)<input type="number" name="temperature" min="32" max="43" step="0.1" placeholder="37.0" required/></label><label>Symptoms<textarea name="symptoms" placeholder="Fever, chills, or how you feel" rows="3"/></label><label>Medication taken?<select name="medication" defaultValue="not-applicable"><option value="not-applicable">Not applicable</option><option value="yes">Yes</option><option value="no">No</option></select></label><button className="button-primary"><Plus size={16}/> Save check-in</button></form><div className="portal-card"><h2>Recent entries</h2>{entries.length ? <div className="tracker-list">{entries.map(entry => <article key={entry.id}><span className="tracker-date">{entry.date}</span><b>{entry.temperature}°C</b><span>{entry.symptoms || 'No symptoms noted'}</span><small>Medication: {entry.medication === 'yes' ? 'taken' : entry.medication === 'no' ? 'missed' : 'not applicable'}</small></article>)}</div> : <EmptyState text="No check-ins yet. Your first entry will appear here."/>}</div></div><p className="portal-privacy"><ShieldCheck size={15}/> This prototype stores tracker entries only in your browser. It does not sync between devices.</p></section>;

    if (section === 'mcq') { const questions = ['Have you had a fever or felt unusually hot?', 'Have you had chills or sweating?', 'Do you have a headache or body aches?', 'Have you felt nauseated or unusually tired?']; const answered = Object.keys(mcqAnswers).length === questions.length; const symptomsSelected = Object.values(mcqAnswers).filter(answer => answer === 'Yes').length; return <section className="portal-content"><PageHeading title="Quick symptom check" detail="Four questions to help you reflect on how you feel. This check cannot identify malaria or replace a clinical test."/><div className="portal-card mcq-card"><span className="section-kicker">QUICK CHECK-IN</span>{questions.map((question,index)=><div className="mcq-question" key={question}><h2>{question}</h2><div className="mcq-options">{['Yes','No','Not sure'].map(answer=><button type="button" className={mcqAnswers[index]===answer?'selected':''} key={answer} onClick={()=>{setMcqAnswers({...mcqAnswers,[index]:answer});setMcqDone(false)}}>{answer}</button>)}</div></div>)}<button className="button-primary" disabled={!answered} onClick={()=>setMcqDone(true)}>See next step <ArrowRight size={16}/></button>{mcqDone&&<div className="inline-guidance"><b>{symptomsSelected ? 'You noted one or more symptoms. Consider contacting a qualified health professional, especially if symptoms persist or worsen.' : 'Keep monitoring how you feel. Contact a health professional if symptoms develop or you remain concerned.'}</b><p>A symptom checklist cannot diagnose malaria or rule out another illness. An approved test is needed to confirm malaria.</p><div className="result-actions"><button className="button-text" onClick={openCheck}>Open full Symptom & Risk Checker <ArrowRight size={15}/></button><button className="button-text" onClick={()=>{setMcqAnswers({});setMcqDone(false)}}>Start over</button></div></div>}</div></section>; }

    if (section === 'emergency') return <section className="portal-content"><PageHeading title="Red-flag & emergency guide" detail="If someone has any of these warning signs, seek emergency care now. Do not wait for an online check."/><div className="urgent-banner"><AlertTriangle size={20}/><div><b>Emergency warning signs</b><span>Contact your local emergency service or go to the nearest emergency department.</span></div></div><div className="portal-card emergency-list">{['Difficulty breathing', 'Seizure or fainting', 'Confusion or hard to wake', 'Repeated vomiting or unable to keep fluids down', 'Severe weakness or rapidly worsening condition'].map((item, index) => <div key={item}><span>0{index + 1}</span><b>{item}</b><Check size={17}/></div>)}</div><button className="button-primary" onClick={openLabs}>Find nearby clinics <MapPin size={16}/></button><p className="portal-privacy">This guide does not replace emergency services or clinical advice.</p></section>;

    if (section === 'reminders') return <section className="portal-content"><PageHeading title="Medication & follow-up reminders" detail="Save a medication or follow-up reminder on this device. This prototype does not send scheduled notifications or messages."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveReminder}><h2>Set a reminder</h2><label>Reminder title<input name="title" placeholder="Follow-up test" required/></label><label>Date and time<input type="datetime-local" name="time" min={new Date().toISOString().slice(0, 16)} required/></label><label>Type<select name="kind"><option>Medication</option><option>Follow-up test</option><option>Appointment</option></select></label><button className="button-primary"><Plus size={16}/> Add reminder</button></form><div className="portal-card"><h2>Upcoming reminders</h2>{reminders.length ? <div className="reminder-list">{reminders.map(item => <article key={item.id}><span className="quick-icon green-bg"><Pill size={18}/></span><div><b>{item.title}</b><small>{item.kind} · {new Date(item.time).toLocaleString()}</small></div><button aria-label={`Remove ${item.title}`} onClick={() => setReminders(reminders.filter(reminder => reminder.id !== item.id))}><X size={16}/></button></article>)}</div> : <EmptyState text="No reminders added yet."/>}</div></div></section>;

    if (section === 'reports') { const latest = readStore(screeningStoreKey)[0]; const verifyUrl = latest?.reportToken ? `${window.location.origin}/#verify=${encodeURIComponent(latest.reportToken)}` : ''; return <section className="portal-content"><PageHeading title="Reports & PDF" detail="Save the screening summary as a PDF. Its QR signature can be checked on the ParaSight AI website; verification confirms the signature only, not a diagnosis."/><div className="portal-card report-card"><div className="report-icon"><FileText size={23}/></div><div><span className="section-kicker">SCREENING REPORT</span><h2>{latest ? 'Latest image screening summary' : 'No screening report yet'}</h2><p>{latest ? `${latest.result === 'possible_parasites_detected' ? 'Possible parasites flagged' : 'No parasites flagged'} · ${Math.round((latest.confidence || 0) * 100)}% model confidence · ${new Date(latest.createdAt).toLocaleString()}` : 'Run an image screening to create a report.'}</p></div><button className="button-primary" onClick={report} disabled={!latest}>Save as PDF <ArrowRight size={16}/></button></div><div className="portal-card report-qr-card"><div><h2>QR report verification</h2><p className="portal-muted">Scan to check that this summary was signed by the screening service. No patient name or uploaded image is included. A signature does not confirm clinical accuracy or clinician review.</p>{latest && !latest.reportToken && <p className="portal-muted">This report predates QR verification. Run a new image screening to create a signed QR code.</p>}</div>{verifyUrl&&<QRCodeSVG value={verifyUrl} size={132} level="Q" title="Signed screening report verification code"/>}</div></section>; }

    if (section === 'video') return <section className="portal-content"><PageHeading title="Doctor video consultation" detail="Create a private call link and invite your clinician. The call is peer-to-peer and is not recorded."/><div className="portal-card call-safety-note"><ShieldCheck size={16}/><span>Only share an invite link with the clinician you expect. ParaSight AI does not verify clinician identity. Video calls need camera and microphone access; some networks require a TURN relay and may not connect.</span></div><div className="video-layout"><div className="portal-card video-card"><div className="video-stream-grid">{cameraStream ? <video className="video-local" ref={element => { if (element && element.srcObject !== cameraStream) element.srcObject = cameraStream; }} autoPlay muted playsInline aria-label="Your camera"/> : <div className="video-preview"><span><Video size={35}/><b>Your camera</b><small>Camera is off</small></span></div>}{remoteStream ? <video className="video-remote" ref={element => { if (element && element.srcObject !== remoteStream) element.srcObject = remoteStream; }} autoPlay playsInline aria-label="Clinician video"/> : <div className="video-preview remote-empty"><span><Stethoscope size={32}/><b>Clinician</b><small>Waiting for the invited participant</small></span></div>}</div><p className="portal-muted">{cameraMessage}</p>{roomId && <small className="call-room-id">Room code: {roomId}</small>}<div className="video-actions">{cameraStream ? <button className="button-text" onClick={stopCamera}>End call <X size={15}/></button> : roomId ? <button className="button-primary" onClick={startVideoCall}><Video size={16}/> Join call</button> : <button className="button-primary" onClick={createCallRoom}><Video size={16}/> Create clinician invite</button>}</div></div><div className="portal-card call-invite-card"><span className="section-kicker">PRIVATE INVITE</span><h2>Invite a clinician</h2>{inviteUrl ? <><p className="portal-muted">Send this link directly to the clinician. Anyone with the link can attempt to join the room.</p><input className="call-invite-input" readOnly value={inviteUrl} aria-label="Clinician invite link"/><button className="button-primary" onClick={copyInvite}>Copy invite link</button></> : roomId ? <p className="portal-muted">This page was opened with a call invite. Join when you are ready.</p> : <><p className="portal-muted">You can first request an appointment, then create a call link to share with that clinician.</p><button className="button-text" onClick={() => navigate('appointments')}>Request a visit <ArrowRight size={15}/></button></>}</div></div><p className="portal-privacy">This demo does not store call recordings or verify medical credentials. Do not use it for emergencies.</p></section>;

    if (section === 'appointments') return <section className="portal-content"><PageHeading title="Appointment requests" detail="Send a preferred visit time to the care coordinator. The clinic must confirm an available slot before your visit is booked."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveAppointment}><h2>Request a visit</h2><label>Your name<input name="patient_name" defaultValue={account?.name || ''} autoComplete="name" required/></label><label>Email address<input type="email" name="patient_email" defaultValue={account?.email || ''} autoComplete="email" required/></label><label>Clinic or laboratory<input name="clinic" placeholder="Enter the clinic name" required/></label><label>Preferred date<input type="date" name="date" min={new Date().toISOString().slice(0, 10)} required/></label><label>Preferred time<select name="slot" defaultValue="" required><option value="" disabled>Choose a time window</option><option>Morning</option><option>Afternoon</option><option>Evening</option></select></label><label>Visit reason<input name="reason" placeholder="Testing or follow-up" required/></label><button className="button-primary"><CalendarDays size={16}/> Request a slot</button><small>A request is not a confirmed booking. The clinic will need to confirm the time.</small></form><div className="portal-card"><h2>Saved requests</h2>{appointments.length ? <div className="reminder-list">{appointments.map(item => <article key={item.id}><span className="quick-icon green-bg"><CalendarDays size={18}/></span><div><b>{item.clinic}</b><small>{item.date} · {item.slot} · {item.reason}</small><small>{item.state || 'Saved on this device'}</small></div><button aria-label={`Remove request for ${item.clinic}`} onClick={() => setAppointments(appointments.filter(appointment => appointment.id !== item.id))}><X size={16}/></button></article>)}</div> : <EmptyState text="Appointment requests saved here will appear in this list."/>}</div></div><div className="portal-card map-search-actions"><button className="button-primary" onClick={openLabs}>Find a clinic <MapPin size={15}/></button></div></section>;

    if (section === 'labs') return <section className="portal-content"><PageHeading title="Nearby labs & clinics" detail="Search by neighborhood or city, or use your location to see nearby facilities on the map."/><ClinicFinder onBook={onBookClinic}/></section>;

    return <section className="portal-content"><div className="portal-welcome"><div><span className="section-kicker">PARASIGHT AI · PATIENT SPACE</span><h1>{t.welcome},<br/><em>{account?.name || 'there'}.</em></h1><p>{t.note}</p></div><label className="language-select"><Languages size={16}/><select value={language} onChange={event => setLanguage(event.target.value)} aria-label="Language"><option>English</option><option>हिन्दी</option><option>मराठी</option></select></label></div><div className="overview-metrics"><article><span>Health logs</span><b>{entries.length}</b><small>saved in this browser</small></article><article><span>Appointment requests</span><b>{appointments.length}</b><small>saved on this device</small></article><article><span>Image screenings</span><b>{readStore(screeningStoreKey).length}</b><small>current browser only</small></article><article><span>Reminders</span><b>{reminders.length}</b><small>on this device</small></article></div><div className="overview-heading"><div><span className="section-kicker">YOUR TOOLS</span><h2>Choose your next step</h2></div><button className="button-text" onClick={openChat}>Ask the care guide <MessageCircle size={15}/></button></div><div className="module-grid">{modules.filter(item => item.id !== 'overview').map((item, index) => {const Icon = item.icon; return <button className={`module-card module-tone-${index % 4}`} key={item.id} onClick={() => item.id === 'check' ? openCheck() : item.id === 'screen' ? openScreen() : item.id === 'labs' ? openLabs() : navigate(item.id)}><span className="module-icon"><Icon size={19}/></span><span className="module-text"><b>{moduleLabel(item)}</b><small>{item.description}</small></span><ChevronRight size={17}/></button>;})}</div><div className="overview-lower"><article className="portal-card"><div className="overview-heading"><div><span className="section-kicker">WELLBEING SNAPSHOT</span><h2>Temperature log</h2></div><button className="button-text" onClick={() => navigate('tracker')}>Add an entry <Plus size={15}/></button></div>{entries.length ? <div className="mini-chart" role="img" aria-label="Recent temperature log chart">{entries.slice(0, 7).reverse().map(entry => <div key={entry.id}><span style={{ height: `${Math.min(100, Math.max(18, (Number(entry.temperature) - 34) * 12))}%` }}/><small>{entry.date.slice(5)}</small></div>)}</div> : <EmptyState text="Your temperature and symptom trend will appear after you log a check-in."/>}</article><article className="portal-card emergency-compact"><AlertTriangle size={19}/><span className="section-kicker">SAFETY FIRST</span><h2>Know when to seek urgent care.</h2><p>Breathing difficulty, seizure, confusion, or repeated vomiting need immediate medical attention.</p><button className="button-text" onClick={() => navigate('emergency')}>View emergency guide <ArrowRight size={15}/></button></article></div><p className="portal-disclaimer"><ShieldCheck size={15}/> Screening and symptom guidance are not diagnoses. Confirm concerns with a qualified clinician and an approved lab test.</p></section>;
  }

  return <main className="patient-portal"><aside className="portal-sidebar"><button className="portal-brand" onClick={() => navigate('overview')}><span><Activity size={18}/></span><b>ParaSight <i>AI</i></b></button><div className="portal-nav-label">{account ? 'PATIENT MENU' : 'PUBLIC TOOLS'}</div><nav>{modules.filter(item => account || item.id === 'labs').map(item => { const Icon = item.icon; const active = current.id === item.id; return <button key={item.id} className={active ? 'active' : ''} onClick={() => item.id === 'check' ? openCheck() : item.id === 'screen' ? openScreen() : item.id === 'labs' ? openLabs() : navigate(item.id)}><Icon size={17}/><span>{moduleLabel(item)}</span></button>; })}{account && <button onClick={openChat}><MessageCircle size={17}/><span>Health chatbot</span></button>}</nav>{account ? <div className="portal-sidebar-bottom"><span className="portal-user-initial">{(account.name || 'P').slice(0, 1).toUpperCase()}</span><div><b>{account.name}</b><small>{account.email}</small></div><button aria-label="Sign out" onClick={logout}><ArrowRight size={16}/></button></div> : <button className="portal-login-link" onClick={openLogin}>Sign in to save your health records <ArrowRight size={14}/></button>}</aside><div className="portal-main"><header className="portal-topbar"><div><span className="portal-mobile-brand">ParaSight AI</span><span className="breadcrumb-label">{account ? 'Patient space' : 'Care tools'} <ChevronRight size={13}/> {moduleLabel(current)}</span></div><div className="portal-top-actions"><button onClick={account ? openChat : openLogin}>{account ? <><MessageCircle size={16}/> Ask care guide</> : 'Sign in'} </button>{account && <button className="portal-avatar" onClick={logout} title="Sign out">{(account.name || 'P').slice(0, 1).toUpperCase()}</button>}</div></header><MainContent/>{toast && <div className="portal-toast" role="status">{toast}</div>}</div></main>;
}

function PageHeading({ title, detail }) { return <header className="portal-page-heading"><span className="section-kicker">PATIENT TOOLS</span><h1>{title}</h1><p>{detail}</p></header>; }
function EmptyState({ text }) { return <div className="portal-empty"><HeartPulse size={21}/><span>{text}</span></div>; }
