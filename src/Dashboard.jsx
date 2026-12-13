import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  { id: 'home-testing', label: 'Home Sample Collection', icon: ClipboardList, description: 'Request a sample collection and view reports' },
  { id: 'tester', label: 'Tester Workspace', icon: ClipboardList, description: 'Manage home collection requests and reports' },
  { id: 'doctor', label: 'Doctor Workspace', icon: Stethoscope, description: 'Manage your doctor profile and availability' },
  { id: 'reports', label: 'Reports & PDF', icon: FileText, description: 'View or print your report summary' },
  { id: 'reminders', label: 'Medication Reminders', icon: Clock3, description: 'Save medication and follow-up reminders' },
  { id: 'video', label: 'Doctor Video Call', icon: Video, description: 'Prepare for a clinician consultation' },
  { id: 'model', label: 'Model Details', icon: FileText, description: 'Architecture, data, and evaluation details' },
];

const copy = {
  English: { welcome: 'Your health overview', note: 'A clear next step, at your pace.' },
  हिन्दी: { welcome: 'आपका स्वास्थ्य डैशबोर्ड', note: 'आपकी गति से अगला सही कदम।', labels: { overview: 'डैशबोर्ड', check: 'लक्षण और जोखिम जांच', mcq: 'त्वरित लक्षण प्रश्न', tracker: 'स्वास्थ्य ट्रैकर', emergency: 'आपातकालीन मार्गदर्शिका', screen: 'छवि स्क्रीनिंग', labs: 'जांच केंद्र और क्लिनिक', appointments: 'अपॉइंटमेंट अनुरोध', reports: 'रिपोर्ट और PDF', reminders: 'दवा अनुस्मारक', video: 'डॉक्टर वीडियो कॉल' } },
  मराठी: { welcome: 'तुमचा आरोग्य डॅशबोर्ड', note: 'तुमच्या गतीने पुढचे योग्य पाऊल.', labels: { overview: 'डॅशबोर्ड', check: 'लक्षणे आणि जोखीम तपासणी', mcq: 'जलद लक्षण प्रश्न', tracker: 'आरोग्य ट्रॅकर', emergency: 'आपत्कालीन मार्गदर्शक', screen: 'प्रतिमा तपासणी', labs: 'तपासणी केंद्रे आणि क्लिनिक', appointments: 'भेटीची विनंती', reports: 'अहवाल आणि PDF', reminders: 'औषध स्मरणपत्रे', video: 'डॉक्टर व्हिडिओ कॉल' } },
};

function readStore(key, fallback = []) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') || fallback; } catch { return fallback; }
}

export default function Dashboard({ account, section = 'overview', navigate, logout, openChat, openCheck, openScreen, openLabs, openLogin, onBookClinic, onRequestAppointment, onProfileUpdated }) {
  const patientStoreKey = account?.id || account?.email || 'local';
  const screeningStoreKey = `parasight_screen_history_${patientStoreKey}`;
  const [language, setLanguage] = useState(() => localStorage.getItem('parasight_language') || 'English');
  const [entries, setEntries] = useState(() => readStore(`parasight_tracker_${patientStoreKey}`));
  const [reminders, setReminders] = useState(() => readStore(`parasight_reminders_${patientStoreKey}`));
  const [appointments, setAppointments] = useState(() => readStore(`parasight_appointments_${patientStoreKey}`));
  const [doctors, setDoctors] = useState([]);
  const [doctorProfile, setDoctorProfile] = useState(null);
  const [accountProfile, setAccountProfile] = useState(null);
  const [profilePhotoDraft, setProfilePhotoDraft] = useState('');
  const [doctorSearch, setDoctorSearch] = useState('');
  const [doctorSort, setDoctorSort] = useState('rating-desc');
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [scheduledAppointments, setScheduledAppointments] = useState([]);
  const [collectionOrders, setCollectionOrders] = useState([]);
  const [collectionTesters, setCollectionTesters] = useState([]);
  const [selectedTesterId, setSelectedTesterId] = useState('');
  const [selectedTesterSlotId, setSelectedTesterSlotId] = useState('');
  const [requestArea, setRequestArea] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleMessage, setScheduleMessage] = useState('');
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
  const current = section === 'settings' ? { id: 'settings', label: 'Settings' } : modules.find(item => item.id === section) || modules[0];
  const visibleModules = account?.role === 'doctor' ? modules.filter(item => ['overview', 'doctor', 'video', 'model'].includes(item.id)) : account?.role === 'tester' ? modules.filter(item => ['overview', 'tester', 'model'].includes(item.id)) : modules.filter(item => !['doctor', 'tester'].includes(item.id));
  const symptomHistory = readStore(`parasight_symptom_history_${patientStoreKey}`);
  const filteredCollectionTesters = collectionTesters.filter(tester => !requestArea.trim() || tester.serviceArea.toLowerCase().includes(requestArea.trim().toLowerCase()) || requestArea.trim().toLowerCase().includes(tester.serviceArea.toLowerCase()));
  const filteredDoctors = useMemo(() => doctors.filter(doctor => `${doctor.name} ${doctor.specialty} ${doctor.clinic}`.toLowerCase().includes(doctorSearch.toLowerCase())).sort((a,b) => doctorSort === 'rating-asc' ? a.rating-b.rating : doctorSort === 'fee-high' ? b.consultationFee-a.consultationFee : doctorSort === 'fee-low' ? a.consultationFee-b.consultationFee : b.rating-a.rating), [doctors, doctorSearch, doctorSort]);
  const upcomingAppointments = scheduledAppointments.filter(item => new Date(item.starts_at).getTime() >= Date.now()).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
  const previousAppointments = scheduledAppointments.filter(item => new Date(item.starts_at).getTime() < Date.now()).sort((a,b)=>new Date(b.starts_at)-new Date(a.starts_at));

  async function schedulingRequest(action, method = 'GET', payload) {
    const response = await fetch(`/api/doctor?action=${action}`, { method, headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined, body: method === 'POST' ? JSON.stringify(payload || {}) : undefined });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not complete scheduling request.');
    return data;
  }

  async function collectionRequest(action, method = 'GET', payload) {
    const response = await fetch(`/api/testing?action=${action}`, { method, headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined, body: method === 'POST' ? JSON.stringify(payload || {}) : undefined });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not complete the home collection request.');
    return data;
  }

  async function refreshCollectionOrders() {
    try { const result = await collectionRequest('list'); setCollectionOrders(result.orders || []); }
    catch (error) { setScheduleError(error.message); }
  }

  async function refreshTesterDirectory() {
    try { const result = await collectionRequest('directory'); setCollectionTesters(result.testers || []); }
    catch (error) { setScheduleError(error.message); }
  }

  async function submitCollectionOrder(event) {
    event.preventDefault(); setScheduleError(''); setScheduleMessage('');
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    try { await collectionRequest('create', 'POST', { ...values, testerId: selectedTesterId, slotId: selectedTesterSlotId }); form.reset(); setSelectedTesterSlotId(''); setScheduleMessage('Request sent to your selected tester. It will show as awaiting confirmation until they accept it.'); await refreshCollectionOrders(); await refreshTesterDirectory(); }
    catch (error) { setScheduleError(error.message); }
  }

  async function updateCollectionOrder(action, payload, message) {
    setScheduleError(''); setScheduleMessage('');
    try { await collectionRequest(action, 'POST', payload); setScheduleMessage(message); await refreshCollectionOrders(); }
    catch (error) { setScheduleError(error.message); }
  }

  async function refreshSchedule() {
    setScheduleError('');
    try {
      const own = await schedulingRequest('mine');
      setScheduledAppointments(own.appointments || []);
      if (account?.role === 'patient') {
        const directory = await schedulingRequest('directory');
        setDoctors(directory.doctors || []);
      } else if (account?.role === 'doctor') {
        const profile = await schedulingRequest('profile');
        setDoctorProfile(profile.profile || null);
      }
    } catch (error) { setScheduleError(error.message); }
  }

  useEffect(() => {
    if (!account) return undefined;
    refreshSchedule();
    if (account.role === 'patient' || account.role === 'tester') refreshCollectionOrders();
    if (account.role === 'patient') refreshTesterDirectory();
    if (account.role !== 'doctor' && account.role !== 'tester') return undefined;
    const timer = setInterval(() => { refreshSchedule(); if (account.role === 'tester') refreshCollectionOrders(); }, 20000);
    return () => clearInterval(timer);
  }, [account?.id]);

  useEffect(() => {
    if (!account) return;
    fetch('/api/profile').then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load profile.');
      setAccountProfile(data.profile || {});
      setProfilePhotoDraft('');
      onProfileUpdated?.(data.user);
    }).catch(error => setScheduleError(error.message));
  }, [account?.id]);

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

  async function startVideoCall(callRoom = roomId, role = callRole) {
    if (!callRoom) { setCameraMessage('Choose a booked appointment to join its call.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      const socket = new WebSocket(`wss://parasight-ai-model.onrender.com/signal/${encodeURIComponent(callRoom)}`);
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
      socket.onopen = () => { for (const candidate of candidatesToSend.splice(0)) socket.send(candidate); setCameraMessage(role === 'doctor' ? 'Appointment call connected. Waiting for the patient…' : 'Appointment call connected. Waiting for the doctor…'); };
      socket.onerror = () => setCameraMessage('Could not connect to the call signaling service. The Render service may be starting; try again shortly.');
      socket.onclose = () => { if (peerRef.current === peer && peer.connectionState !== 'connected') setCameraMessage('Call signaling disconnected.'); };
      socket.onmessage = async event => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'peer-joined' && role === 'patient' && !peer.remoteDescription) {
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

  async function saveDoctorProfile(event) {
    event.preventDefault();
    setScheduleError(''); setScheduleMessage('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try { await schedulingRequest('profile', 'POST', data); setScheduleMessage('Doctor profile saved. The profile is self-reported and awaits independent credential verification.'); }
    catch (error) { setScheduleError(error.message); }
  }

  async function publishSlot(event) {
    event.preventDefault(); setScheduleError(''); setScheduleMessage('');
    const form = event.currentTarget; const data = Object.fromEntries(new FormData(form));
    try { await schedulingRequest('slot', 'POST', { startsAt: new Date(data.startsAt).toISOString(), durationMinutes: Number(data.durationMinutes) }); form.reset(); setScheduleMessage('Appointment slot published.'); await refreshSchedule(); }
    catch (error) { setScheduleError(error.message); }
  }

  async function bookDoctorSlot(doctor, slot) {
    setScheduleError(''); setScheduleMessage('');
    try { await schedulingRequest('book', 'POST', { doctorId: doctor.id, slotId: slot.id }); setScheduleMessage(`Appointment request sent to Dr. ${doctor.name}. The doctor must confirm it before you can join the video call.`); await refreshSchedule(); }
    catch (error) { setScheduleError(error.message); }
  }

  async function joinScheduledCall(appointmentId) {
    setScheduleError(''); setCameraMessage('Checking appointment access…');
    try {
      const access = await schedulingRequest('call-access', 'POST', { appointmentId });
      setRoomId(access.roomId); setCallRole(access.role); navigate('video');
      await startVideoCall(access.roomId, access.role);
    } catch (error) { setScheduleError(error.message); setCameraMessage(error.message); }
  }

  async function confirmAppointment(appointmentId) {
    setScheduleError(''); setScheduleMessage('');
    try { await schedulingRequest('respond', 'POST', { appointmentId }); setScheduleMessage('Appointment confirmed. The patient can join the call shortly before the scheduled time.'); await refreshSchedule(); }
    catch (error) { setScheduleError(error.message); }
  }

  function localDateTime(value) { return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); }

  function selectProfilePhoto(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 500 * 1024) {
      setScheduleError('Choose a PNG, JPEG, or WebP photo under 500 KB.');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => { setProfilePhotoDraft(String(reader.result || '')); setScheduleError(''); };
    reader.onerror = () => setScheduleError('Could not read that photo. Try another image.');
    reader.readAsDataURL(file);
  }

  async function saveUserProfile(event) {
    event.preventDefault();
    setScheduleError(''); setScheduleMessage('');
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const payload = {
      ...form,
      photoData: profilePhotoDraft || accountProfile?.photo_data || '',
    };
    try {
      const response = await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save your profile.');
      setAccountProfile(data.profile || {}); setProfilePhotoDraft(''); onProfileUpdated?.(data.user);
      setScheduleMessage('Profile saved.');
    } catch (error) { setScheduleError(error.message); }
  }

  async function saveDoctorProfilePhoto() {
    if (!profilePhotoDraft) { navigate('settings'); return; }
    setScheduleError(''); setScheduleMessage('');
    try {
      const response = await fetch('/api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        name: account?.name || '', phone: accountProfile?.phone || '', birthDate: accountProfile?.birth_date || '',
        gender: accountProfile?.gender || '', location: accountProfile?.location || '', bloodGroup: accountProfile?.blood_group || '',
        emergencyContact: accountProfile?.emergency_contact || '', allergies: accountProfile?.allergies || '', photoData: profilePhotoDraft,
      }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save your profile photo.');
      setAccountProfile(data.profile || {}); setProfilePhotoDraft(''); onProfileUpdated?.(data.user); setScheduleMessage('Profile photo saved.');
    } catch (error) { setScheduleError(error.message); }
  }

  if (section === 'settings') return <section className="portal-content"><PageHeading title="My profile" detail="Update your personal information."/><form className="portal-card tracker-form account-profile-form" onSubmit={saveUserProfile}><div className="profile-photo-editor">{(profilePhotoDraft||accountProfile?.photo_data)?<img src={profilePhotoDraft||accountProfile.photo_data} alt="Profile"/>:<span className="profile-photo-placeholder">{(account?.name||'P').slice(0,1).toUpperCase()}</span>}<label>Profile photo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectProfilePhoto}/><small>PNG, JPEG, or WebP · up to 500 KB</small></label>{(profilePhotoDraft||accountProfile?.photo_data)&&<button type="button" className="button-text" onClick={()=>{setProfilePhotoDraft('');setAccountProfile({...accountProfile,photo_data:''})}}>Remove photo</button>}</div><div className="profile-fields-grid"><label>Full name<input name="name" defaultValue={account?.name||''} required maxLength="100"/></label><label>Email<input value={account?.email||''} readOnly/></label><label>Phone<input name="phone" defaultValue={accountProfile?.phone||''} autoComplete="tel"/></label><label>Date of birth<input name="birthDate" type="date" defaultValue={accountProfile?.birth_date?.slice?.(0,10)||''}/></label><label>Gender<input name="gender" defaultValue={accountProfile?.gender||''} maxLength="40"/></label><label>City or area<input name="location" defaultValue={accountProfile?.location||''} maxLength="180"/></label><label>Blood group<select name="bloodGroup" defaultValue={accountProfile?.blood_group||''}><option value="">Prefer not to say</option>{['A+','A-','B+','B-','AB+','AB-','O+','O-'].map(value=><option key={value}>{value}</option>)}</select></label><label>Emergency contact<input name="emergencyContact" defaultValue={accountProfile?.emergency_contact||''} maxLength="100"/></label><label className="profile-wide-field">Allergies or important health notes<textarea name="allergies" rows="3" defaultValue={accountProfile?.allergies||''} maxLength="1000"/></label></div><label className="settings-language">Dashboard language<select value={language} onChange={event=>setLanguage(event.target.value)}><option>English</option><option>हिन्दी</option><option>मराठी</option></select></label>{scheduleError&&<p className="auth-message" role="alert">{scheduleError}</p>}{scheduleMessage&&<p className="portal-privacy" role="status">{scheduleMessage}</p>}<button className="button-primary">Save profile</button></form></section>;

  function report() {
    const summary = readStore(screeningStoreKey);
    if (!summary.length) { setToast('No screening report is saved in this browser yet.'); setTimeout(() => setToast(''), 3000); return; }
    window.print();
  }

  function MainContent() {
    if (account?.role === 'tester' && section === 'overview') return <section className="portal-content"><PageHeading title="Tester dashboard" detail="Manage home sample collection requests and deliver reports to patients."/><div className="overview-metrics"><article><span>Requests</span><b>{collectionOrders.length}</b><small>available or assigned</small></article><article><span>Awaiting action</span><b>{collectionOrders.filter(order=>['requested','accepted','collected','processing'].includes(order.status)).length}</b><small>open requests</small></article></div><button className="button-primary" onClick={()=>navigate('tester')}>Open tester workspace <ArrowRight size={16}/></button></section>;
    if (section === 'tracker') return <section className="portal-content"><PageHeading title="Health tracker" detail="Log how you feel over time. Entries stay in this browser on this device."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveEntry}><h2>Add today’s check-in</h2><label>Date<input type="date" name="date" defaultValue={new Date().toISOString().slice(0, 10)} required/></label><label>Temperature (°C)<input type="number" name="temperature" min="32" max="43" step="0.1" placeholder="37.0" required/></label><label>Symptoms<textarea name="symptoms" placeholder="Fever, chills, or how you feel" rows="3"/></label><label>Medication taken?<select name="medication" defaultValue="not-applicable"><option value="not-applicable">Not applicable</option><option value="yes">Yes</option><option value="no">No</option></select></label><button className="button-primary"><Plus size={16}/> Save check-in</button></form><div className="portal-card"><h2>Recent entries</h2>{entries.length ? <div className="tracker-list">{entries.map(entry => <article key={entry.id}><span className="tracker-date">{entry.date}</span><b>{entry.temperature}°C</b><span>{entry.symptoms || 'No symptoms noted'}</span><small>Medication: {entry.medication === 'yes' ? 'taken' : entry.medication === 'no' ? 'missed' : 'not applicable'}</small></article>)}</div> : <EmptyState text="No check-ins yet. Your first entry will appear here."/>}</div></div><p className="portal-privacy"><ShieldCheck size={15}/> This prototype stores tracker entries only in your browser. It does not sync between devices.</p></section>;

    if (section === 'mcq') { const questions = ['Have you had a fever or felt unusually hot?', 'Have you had chills or sweating?', 'Do you have a headache or body aches?', 'Have you felt nauseated or unusually tired?']; const answered = Object.keys(mcqAnswers).length === questions.length; const symptomsSelected = Object.values(mcqAnswers).filter(answer => answer === 'Yes').length; return <section className="portal-content"><PageHeading title="Quick symptom check" detail="Four questions to help you reflect on how you feel. This check cannot identify malaria or replace a clinical test."/><div className="portal-card mcq-card"><span className="section-kicker">QUICK CHECK-IN</span>{questions.map((question,index)=><div className="mcq-question" key={question}><h2>{question}</h2><div className="mcq-options">{['Yes','No','Not sure'].map(answer=><button type="button" className={mcqAnswers[index]===answer?'selected':''} key={answer} onClick={()=>{setMcqAnswers({...mcqAnswers,[index]:answer});setMcqDone(false)}}>{answer}</button>)}</div></div>)}<button className="button-primary" disabled={!answered} onClick={()=>setMcqDone(true)}>See next step <ArrowRight size={16}/></button>{mcqDone&&<div className="inline-guidance"><b>{symptomsSelected ? 'You noted one or more symptoms. Consider contacting a qualified health professional, especially if symptoms persist or worsen.' : 'Keep monitoring how you feel. Contact a health professional if symptoms develop or you remain concerned.'}</b><p>A symptom checklist cannot diagnose malaria or rule out another illness. An approved test is needed to confirm malaria.</p><div className="result-actions"><button className="button-text" onClick={openCheck}>Open full Symptom & Risk Checker <ArrowRight size={15}/></button><button className="button-text" onClick={()=>{setMcqAnswers({});setMcqDone(false)}}>Start over</button></div></div>}</div></section>; }

    if (section === 'emergency') return <section className="portal-content"><PageHeading title="Red-flag & emergency guide" detail="If someone has any of these warning signs, seek emergency care now. Do not wait for an online check."/><div className="urgent-banner"><AlertTriangle size={20}/><div><b>Emergency warning signs</b><span>Contact your local emergency service or go to the nearest emergency department.</span></div></div><div className="portal-card emergency-list">{['Difficulty breathing', 'Seizure or fainting', 'Confusion or hard to wake', 'Repeated vomiting or unable to keep fluids down', 'Severe weakness or rapidly worsening condition'].map((item, index) => <div key={item}><span>0{index + 1}</span><b>{item}</b><Check size={17}/></div>)}</div><button className="button-primary" onClick={openLabs}>Find nearby clinics <MapPin size={16}/></button><p className="portal-privacy">This guide does not replace emergency services or clinical advice.</p></section>;

    if (section === 'reminders') return <section className="portal-content"><PageHeading title="Medication & follow-up reminders" detail="Save a medication or follow-up reminder on this device. This prototype does not send scheduled notifications or messages."/><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={saveReminder}><h2>Set a reminder</h2><label>Reminder title<input name="title" placeholder="Follow-up test" required/></label><label>Date and time<input type="datetime-local" name="time" min={new Date().toISOString().slice(0, 16)} required/></label><label>Type<select name="kind"><option>Medication</option><option>Follow-up test</option><option>Appointment</option></select></label><button className="button-primary"><Plus size={16}/> Add reminder</button></form><div className="portal-card"><h2>Upcoming reminders</h2>{reminders.length ? <div className="reminder-list">{reminders.map(item => <article key={item.id}><span className="quick-icon green-bg"><Pill size={18}/></span><div><b>{item.title}</b><small>{item.kind} · {new Date(item.time).toLocaleString()}</small></div><button aria-label={`Remove ${item.title}`} onClick={() => setReminders(reminders.filter(reminder => reminder.id !== item.id))}><X size={16}/></button></article>)}</div> : <EmptyState text="No reminders added yet."/>}</div></div></section>;

    if (section === 'reports') { const latest = readStore(screeningStoreKey)[0]; const verifyUrl = latest?.reportToken ? `${window.location.origin}/#verify=${encodeURIComponent(latest.reportToken)}` : ''; return <section className="portal-content"><PageHeading title="Reports & PDF" detail="Save the screening summary as a PDF. Its QR signature can be checked on the ParaSight AI website; verification confirms the signature only, not a diagnosis."/><div className="portal-card report-card"><div className="report-icon"><FileText size={23}/></div><div><span className="section-kicker">SCREENING REPORT</span><h2>{latest ? 'Latest image screening summary' : 'No screening report yet'}</h2><p>{latest ? `${latest.result === 'possible_parasites_detected' ? 'Possible parasites flagged' : 'No parasites flagged'} · ${Math.round((latest.confidence || 0) * 100)}% model confidence · ${new Date(latest.createdAt).toLocaleString()}` : 'Run an image screening to create a report.'}</p></div><button className="button-primary" onClick={report} disabled={!latest}>Save as PDF <ArrowRight size={16}/></button></div><div className="portal-card report-qr-card"><div><h2>QR report verification</h2><p className="portal-muted">Scan to check that this summary was signed by the screening service. No patient name or uploaded image is included. A signature does not confirm clinical accuracy or clinician review.</p>{latest && !latest.reportToken && <p className="portal-muted">This report predates QR verification. Run a new image screening to create a signed QR code.</p>}</div>{verifyUrl&&<QRCodeSVG value={verifyUrl} size={132} level="Q" title="Signed screening report verification code"/>}</div></section>; }

    if (section === 'video') return <section className="portal-content"><PageHeading title="Booked doctor video call" detail="Video calls are available only for a booked appointment, from 30 minutes before until 2 hours after its start time."/><div className="portal-card call-safety-note"><ShieldCheck size={16}/><span>Doctor profiles are self-reported and are not credential-verified. The call uses peer-to-peer WebRTC and is not recorded. Some networks may block calls because a TURN relay is not configured.</span></div><div className="portal-card video-card"><div className="video-stream-grid">{cameraStream ? <video className="video-local" ref={element => { if (element && element.srcObject !== cameraStream) element.srcObject = cameraStream; }} autoPlay muted playsInline aria-label="Your camera"/> : <div className="video-preview"><span><Video size={35}/><b>Your camera</b><small>Camera is off</small></span></div>}{remoteStream ? <video className="video-remote" ref={element => { if (element && element.srcObject !== remoteStream) element.srcObject = remoteStream; }} autoPlay playsInline aria-label="Other participant video"/> : <div className="video-preview remote-empty"><span><Stethoscope size={32}/><b>Appointment participant</b><small>Waiting for the other person to join</small></span></div>}</div><p className="portal-muted">{cameraMessage}</p>{scheduleError&&<p className="auth-message" role="alert">{scheduleError}</p>}<div className="video-actions">{cameraStream ? <button className="button-text" onClick={stopCamera}>End call <X size={15}/></button> : roomId ? <button className="button-primary" onClick={()=>startVideoCall(roomId,callRole)}><Video size={16}/> Join scheduled call</button> : <button className="button-text" onClick={()=>navigate('appointments')}>View booked appointments <CalendarDays size={15}/></button>}</div></div><p className="portal-privacy">Do not use video calling for emergencies. Contact local emergency services for urgent symptoms.</p></section>;

    if (section === 'home-testing') return <section className="portal-content"><PageHeading title="Order a home sample collection" detail="Request a visit for a sample collection. A request is not a confirmed booking; agree on service, price, and timing with the tester before proceeding."/><p className="call-safety-note"><ShieldCheck size={16}/> Home collection availability depends on independent testers. ParaSight AI does not verify credentials, operate a lab, or validate uploaded reports. Only share information with a tester you trust.</p><div className="portal-two-col"><form className="portal-card tracker-form" onSubmit={submitCollectionOrder}><h2>Request a visit</h2><label>Test or checkup<input name="testType" placeholder="Malaria test or blood test" required maxLength="120"/></label><label>City or service area<input name="area" value={requestArea} onChange={event=>{setRequestArea(event.target.value);setSelectedTesterId('');setSelectedTesterSlotId('')}} required maxLength="180" placeholder="City or postal area"/></label><label>Select tester<select value={selectedTesterId} required onChange={event=>{setSelectedTesterId(event.target.value);setSelectedTesterSlotId('')}}><option value="">Choose a tester</option>{filteredCollectionTesters.map(tester=><option key={tester.id} value={tester.id}>{tester.name} · {tester.organization} · {tester.serviceArea}</option>)}</select></label><label>Available date and slot<select value={selectedTesterSlotId} required onChange={event=>setSelectedTesterSlotId(event.target.value)} disabled={!selectedTesterId}><option value="">Choose an available slot</option>{(collectionTesters.find(tester=>String(tester.id)===String(selectedTesterId))?.slots||[]).map(slot=><option key={slot.id} value={slot.id}>{localDateTime(slot.startsAt)} · {slot.durationMinutes} min</option>)}</select></label><label>Full visit address<textarea name="address" rows="3" required minLength="8" maxLength="600" placeholder="Address where sample collection is requested"/></label><label>Contact phone<input name="phone" type="tel" required maxLength="40" placeholder="Phone number"/></label><label>Notes<textarea name="notes" rows="2" maxLength="1000" placeholder="Optional visit notes"/></label><button className="button-primary"><CalendarDays size={16}/> Send request</button></form><div className="portal-card"><h2>Your home collection requests</h2>{collectionOrders.length?<div className="reminder-list">{collectionOrders.map(order=><article key={order.id}><div><b>{order.test_type}</b><small>{localDateTime(order.preferred_at)} · {order.status}</small><small>{order.status==='declined'?'Tester declined this request. Choose another available slot.':order.tester_name?`Tester: ${order.tester_name}`:'Waiting for a tester'}</small>{order.report&&<div className="home-test-report"><b>Tester report · {order.report.facility}</b><small>Sample {order.report.sampleId} · {order.report.result}</small><p>{order.report.details}</p>{order.report.pdfData&&<a className="button-text" href={order.report.pdfData} download={`ParaSight-report-${order.report.sampleId||order.id}.pdf`}>Download uploaded lab report PDF</a>}<small>Submitted {new Date(order.report.submittedAt).toLocaleString()} by {order.report.submittedBy}. This report is provided by the tester and is not verified by ParaSight AI.</small></div>}</div></article>)}</div>:<EmptyState text="Your requests and submitted reports will appear here."/>}</div></div>{scheduleMessage&&<p className="portal-privacy" role="status">{scheduleMessage}</p>}{scheduleError&&<p className="auth-message" role="alert">{scheduleError}</p>}</section>;

    if (section === 'tester') return <section className="portal-content"><PageHeading title="Home collection tester workspace" detail="Review bookings sent specifically to you, confirm or decline them, update sample status, and submit the testing facility’s report."/><p className="call-safety-note"><ShieldCheck size={16}/> New booking requests appear here while you are signed in. The patient’s visit address and phone are provided for your assigned booking. Tester credentials are self-reported and not verified by ParaSight AI.</p><form className="portal-card tracker-form tester-slot-form" onSubmit={async event=>{event.preventDefault();const form=event.currentTarget;const values=Object.fromEntries(new FormData(form));try{await collectionRequest('slot','POST',{startsAt:new Date(values.startsAt).toISOString(),durationMinutes:Number(values.durationMinutes)});form.reset();setScheduleMessage('Availability slot published. Patients can now request it.');await refreshCollectionOrders()}catch(error){setScheduleError(error.message)}}}><h2>Publish home visit availability</h2><label>Date and time<input type="datetime-local" name="startsAt" min={new Date().toISOString().slice(0,16)} required/></label><label>Visit duration<select name="durationMinutes" defaultValue="60"><option value="30">30 minutes</option><option value="60">1 hour</option><option value="90">1 hour 30 minutes</option><option value="120">2 hours</option></select></label><button className="button-primary"><CalendarDays size={16}/> Publish available slot</button></form>{scheduleError&&<p className="auth-message" role="alert">{scheduleError}</p>}{scheduleMessage&&<p className="portal-privacy" role="status">{scheduleMessage}</p>}<div className="home-test-orders">{collectionOrders.length?collectionOrders.map(order=><article className="portal-card home-test-order" key={order.id}><div><span className="section-kicker">{order.status.toUpperCase()}</span><h2>{order.test_type}</h2><p>{order.patient_name} · {order.area||'Area not listed'}</p><p>{localDateTime(order.preferred_at)}</p>{order.address&&<p><b>Visit address:</b> {order.address}<br/><b>Contact:</b> {order.contact_phone}<br/>{order.notes&&<span><b>Notes:</b> {order.notes}</span>}</p>}{order.report&&<div className="home-test-report"><b>Submitted report</b><p>{order.report.facility} · Sample {order.report.sampleId} · {order.report.result}</p><p>{order.report.details}</p></div>}</div>{order.status==='requested'?<div className="result-actions"><button className="button-primary" onClick={()=>updateCollectionOrder('accept',{orderId:order.id},'Appointment accepted. Please attend at the scheduled time.')}>Accept booking</button><button className="button-secondary" onClick={()=>updateCollectionOrder('decline',{orderId:order.id},'Booking declined. The patient can see this update.')}>Decline</button></div>:order.status==='accepted'?<button className="button-primary" onClick={()=>updateCollectionOrder('status',{orderId:order.id,status:'collected'},'Sample marked collected.')}>Mark sample collected</button>:order.status==='collected'?<button className="button-primary" onClick={()=>updateCollectionOrder('status',{orderId:order.id,status:'processing'},'Sample marked as being processed.')}>Mark processing</button>:order.status==='processing'?<form className="tracker-form home-test-report-form" onSubmit={async event=>{event.preventDefault();const values=Object.fromEntries(new FormData(event.currentTarget));const file=values.reportFile;delete values.reportFile;if(file?.size>1024*1024){setScheduleError('PDF report must be 1 MB or smaller.');return}if(file?.size){values.pdfData=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=reject;reader.readAsDataURL(file)})}await updateCollectionOrder('report',{...values,orderId:order.id},'Report submitted to the patient.')}}><h3>Submit facility report</h3><label>Testing facility<input name="facility" required maxLength="160"/></label><label>Sample ID<input name="sampleId" required maxLength="100"/></label><label>Result<input name="result" required maxLength="120" placeholder="Transcribe the facility result"/></label><label>Report details<textarea name="details" rows="4" required maxLength="3000" placeholder="Enter the testing facility's report text"/></label><label>Attach lab report PDF<input type="file" name="reportFile" accept="application/pdf"/><small>Optional PDF · up to 1 MB</small></label><button className="button-primary">Submit report</button></form>:<b>Report submitted</b>}</article>):<div className="portal-card"><EmptyState text="No open collection requests in your service area yet."/></div>}</div></section>;

    if (section === 'doctor') return <section className="portal-content"><PageHeading title="Doctor workspace" detail="Create your public profile, publish appointment availability, and meet patients through booked video calls."/><p className="call-safety-note"><ShieldCheck size={16}/> Doctor details and license numbers are self-reported. This service does not verify medical credentials.</p><div className="portal-card doctor-photo-card"><div className="doctor-photo-preview">{(profilePhotoDraft||accountProfile?.photo_data)?<img src={profilePhotoDraft||accountProfile.photo_data} alt="Doctor profile"/>:<span>{(account?.name||"D").slice(0,1).toUpperCase()}</span>}</div><label>Doctor profile photo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectProfilePhoto}/><small>PNG, JPEG, or WebP · up to 500 KB</small></label><button type="button" className="button-secondary" onClick={saveDoctorProfilePhoto}>Save photo</button><button type="button" className="button-text" onClick={()=>navigate("settings")}>Personal profile details <ArrowRight size={14}/></button></div><div className="portal-two-col"><form key={doctorProfile?.user_id||'doctor-profile'} className="portal-card tracker-form" onSubmit={saveDoctorProfile}><h2>Doctor profile</h2><label>Specialty<input name="specialty" defaultValue={doctorProfile?.specialty||''} placeholder="General physician" required/></label><label>Medical registration / license number<input name="licenseNumber" defaultValue={doctorProfile?.license_number||''} placeholder="Registration number" required/></label><label>Clinic or practice<input name="clinic" defaultValue={doctorProfile?.clinic||''} placeholder="Clinic name and city" required/></label><label>Years of experience<input name="experienceYears" type="number" min="0" max="80" defaultValue={doctorProfile?.experience_years||0}/></label><label>Online consultation fee (₹)<input name="consultationFee" type="number" min="0" max="1000000" step="0.01" defaultValue={doctorProfile?.consultation_fee||0}/></label><label>Profile introduction<textarea name="bio" rows="3" defaultValue={doctorProfile?.bio||''} placeholder="Languages, experience, consultation details"/></label><button className="button-primary"><Stethoscope size={16}/> Save profile</button></form><form className="portal-card tracker-form" onSubmit={publishSlot}><h2>Publish an appointment slot</h2><label>Date and time<input type="datetime-local" name="startsAt" min={new Date().toISOString().slice(0,16)} required/></label><label>Duration<select name="durationMinutes" defaultValue="30"><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option></select></label><button className="button-primary"><Plus size={16}/> Add available slot</button></form></div>{scheduleMessage&&<p className="portal-privacy" role="status">{scheduleMessage}</p>}{scheduleError&&<p className="auth-message" role="alert">{scheduleError}</p>}<div className="portal-card"><h2>Appointment requests & bookings</h2>{scheduledAppointments.length ? <div className="reminder-list">{scheduledAppointments.map(item=><article key={item.id}><span className="quick-icon green-bg"><CalendarDays size={18}/></span><div><b>{item.patient_name}</b><small>{item.specialty} · {localDateTime(item.starts_at)}</small><small>{item.status==='booked'?'Confirmed':'Waiting for your confirmation'}</small></div>{item.status==='requested'?<button className="button-primary" onClick={()=>confirmAppointment(item.id)}>Confirm appointment <Check size={15}/></button>:<button className="button-text" onClick={()=>joinScheduledCall(item.id)}><Video size={15}/> Join call</button>}</article>)}</div> : <EmptyState text="Appointment requests will appear here."/>}</div></section>;

    if (section === 'appointments') {
      const upcoming = scheduledAppointments.filter(item => new Date(item.starts_at).getTime() >= Date.now());
      const previous = scheduledAppointments.filter(item => new Date(item.starts_at).getTime() < Date.now());
      async function rateAppointment(appointmentId) {
        const stars = document.getElementById(`rating-${appointmentId}`)?.value;
        try { await schedulingRequest('rate', 'POST', { appointmentId, stars: Number(stars) }); setScheduleMessage('Thank you. Your rating was saved.'); await refreshSchedule(); }
        catch (error) { setScheduleError(error.message); }
      }
      return <section className="portal-content"><PageHeading title="Book an online appointment" detail="Find a doctor by name, specialty, or clinic. Compare profiles and fees, then choose an available appointment time."/>
        <div className="doctor-filters"><label>Search doctors<input value={doctorSearch} onChange={event=>setDoctorSearch(event.target.value)} placeholder="Name, specialty, or clinic"/></label><label>Sort doctors<select value={doctorSort} onChange={event=>setDoctorSort(event.target.value)}><option value="rating-desc">Highest rating</option><option value="rating-asc">Lowest rating</option><option value="fee-low">Lowest fee</option><option value="fee-high">Highest fee</option></select></label></div>
        {scheduleError&&<p className="auth-message" role="alert">{scheduleError}</p>}{scheduleMessage&&<p className="portal-privacy" role="status">{scheduleMessage}</p>}
        <div className="doctor-directory">{filteredDoctors.length ? filteredDoctors.map(doctor=><article className="portal-card doctor-listing" key={doctor.id}><div className="doctor-listing-info"><div className="doctor-listing-photo">{doctor.photoData?<img src={doctor.photoData} alt={`Dr. ${doctor.name}`}/>:<span>{doctor.name.slice(0,1).toUpperCase()}</span>}</div><div><span className="section-kicker">{doctor.specialty}</span><h2>Dr. {doctor.name}</h2><p>{doctor.clinic}</p><p>{doctor.experienceYears} years experience · {doctor.ratingCount ? `${doctor.rating.toFixed(1)} / 5 (${doctor.ratingCount} ratings)` : 'No patient ratings yet'} · ₹{doctor.consultationFee} online</p><small className="portal-muted">Credentials: {doctor.verificationStatus==='verified'?'Verified':'Self-reported · not verified'}</small><button className="button-text" onClick={()=>setSelectedDoctorId(selectedDoctorId===String(doctor.id)?'':String(doctor.id))}>{selectedDoctorId===String(doctor.id)?'Hide profile':'View doctor profile'} <ArrowRight size={14}/></button>{selectedDoctorId===String(doctor.id)&&<div className="doctor-profile-details"><h3>Dr. {doctor.name}</h3><p><b>Specialty:</b> {doctor.specialty}</p><p><b>Clinic:</b> {doctor.clinic}</p><p><b>Experience:</b> {doctor.experienceYears} years</p><p><b>Consultation fee:</b> ₹{doctor.consultationFee}</p><p><b>About:</b> {doctor.bio||'No introduction provided.'}</p><p><b>Rating:</b> {doctor.ratingCount?`${doctor.rating.toFixed(1)} / 5 from ${doctor.ratingCount} completed visits`:'No completed-visit ratings yet'}</p></div>}</div></div><div className="doctor-slots"><b>Available appointment slots</b>{doctor.slots.length?doctor.slots.map(slot=><button key={slot.id} className="button-secondary" onClick={()=>bookDoctorSlot(doctor,slot)}><CalendarDays size={14}/>{localDateTime(slot.startsAt)} · {slot.durationMinutes} min · Book</button>):<small>No open slots listed</small>}</div></article>) : <div className="portal-card"><EmptyState text="No doctors match this search or have open slots. Try another search or check back later."/></div>}</div>
        <div className="portal-card appointment-history"><h2>Upcoming appointments</h2>{upcoming.length?<div className="reminder-list">{upcoming.map(item=>{const starts=new Date(item.starts_at);const callOpen=Date.now()>=starts.getTime()-30*60*1000&&Date.now()<=starts.getTime()+2*60*60*1000;const canJoin=item.status==='booked'&&callOpen;return <article key={item.id}><span className="quick-icon green-bg"><CalendarDays size={18}/></span><div><b>Dr. {item.doctor_name}</b><small>{item.specialty} · {localDateTime(item.starts_at)}</small><small>{item.clinic} · {item.status==='booked'?'Confirmed':'Awaiting doctor confirmation'}</small></div><button className="button-primary" disabled={!canJoin} onClick={()=>joinScheduledCall(item.id)}><Video size={15}/>{canJoin?'Join video call':item.status==='requested'?'Awaiting confirmation':'Call opens 30 min before'}</button></article>})}</div>:<EmptyState text="No upcoming appointments."/>}</div>
        <div className="portal-card appointment-history"><h2>Previous appointments</h2>{previous.length?<div className="reminder-list">{previous.map(item=><article key={item.id}><span className="quick-icon green-bg"><CalendarDays size={18}/></span><div><b>Dr. {item.doctor_name}</b><small>{item.specialty} · {localDateTime(item.starts_at)}</small></div>{item.your_rating?<small>Your rating: {item.your_rating} / 5</small>:<div className="rate-doctor"><select id={`rating-${item.id}`} aria-label={`Rate Dr. ${item.doctor_name}`} defaultValue="5"><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select><button className="button-secondary" onClick={()=>rateAppointment(item.id)}>Rate visit</button></div>}</article>)}</div>:<EmptyState text="Your completed appointments will appear here."/>}</div>
        <div className="portal-card appointment-history"><h2>Previous symptom checks</h2>{symptomHistory.length?<div className="tracker-list">{symptomHistory.slice(0,8).map(item=><article key={item.id}><span className="tracker-date">{new Date(item.createdAt).toLocaleDateString()}</span><b>{item.summary==='high'?'Prompt care':item.summary==='moderate'?'Follow up':'Check-in'}</b><span>{Object.entries(item.answers||{}).filter(([,answer])=>answer==='yes').map(([symptom])=>symptom).join(', ')||'No yes answers recorded'}</span></article>)}</div>:<EmptyState text="Your saved symptom checks will appear here. They stay in this browser."/>}</div>
        <div className="portal-card map-search-actions"><button className="button-primary" onClick={openLabs}>Find a clinic <MapPin size={15}/></button></div></section>;
    }

    if (section === 'model') return <ModelDetails/>;

    if (section === 'labs') return <section className="portal-content"><PageHeading title="Nearby labs & clinics" detail="Search by neighborhood or city, or use your location to see nearby facilities on the map."/><ClinicFinder onBook={onBookClinic}/></section>;

    return <section className="portal-content"><div className="portal-welcome"><div><span className="section-kicker">PARASIGHT AI · {account?.role === 'doctor' ? 'DOCTOR WORKSPACE' : 'PATIENT SPACE'}</span><h1>{t.welcome},<br/><em>{account?.name || 'there'}.</em></h1><p>{t.note}</p></div><label className="language-select"><Languages size={16}/><select value={language} onChange={event => setLanguage(event.target.value)} aria-label="Language"><option>English</option><option>हिन्दी</option><option>मराठी</option></select></label></div>{account?.role === 'doctor' ? <div className="module-grid">{visibleModules.filter(item=>item.id!=='overview').map((item,index)=>{const Icon=item.icon;return <button className={`module-card module-tone-${index%4}`} key={item.id} onClick={()=>navigate(item.id)}><span className="module-icon"><Icon size={19}/></span><span className="module-text"><b>{item.label}</b><small>{item.description}</small></span><ChevronRight size={17}/></button>;})}</div> : <><div className="overview-metrics"><article><span>Health logs</span><b>{entries.length}</b><small>saved in this browser</small></article><article><span>Booked appointments</span><b>{scheduledAppointments.length}</b><small>confirmed with doctors</small></article><article><span>Image screenings</span><b>{readStore(screeningStoreKey).length}</b><small>current browser</small></article><article><span>Reminders</span><b>{reminders.length}</b><small>on this device</small></article></div><div className="overview-lower dashboard-records"><article className="portal-card"><div className="overview-heading"><div><span className="section-kicker">SCHEDULE</span><h2>Upcoming appointments</h2></div><button className="button-text" onClick={()=>navigate('appointments')}>Book a doctor <ArrowRight size={14}/></button></div>{upcomingAppointments.length?upcomingAppointments.slice(0,4).map(item=><p className="dashboard-record-row" key={item.id}><b>Dr. {item.doctor_name}</b><span>{localDateTime(item.starts_at)}</span></p>):<EmptyState text="No upcoming doctor appointments."/>}</article><article className="portal-card"><span className="section-kicker">RECENT CHECKS</span><h2>Previous symptom checks</h2>{symptomHistory.length?symptomHistory.slice(0,4).map(item=><p className="dashboard-record-row" key={item.id}><b>{new Date(item.createdAt).toLocaleDateString()}</b><span>{Object.entries(item.answers||{}).filter(([,answer])=>answer==='yes').map(([symptom])=>symptom).join(', ')||'No yes answers'}</span></p>):<EmptyState text="Symptom checks you complete will appear here. Saved only in this browser."/>}</article></div><div className="overview-heading"><div><span className="section-kicker">YOUR TOOLS</span><h2>Choose your next step</h2></div><button className="button-text" onClick={openChat}>Ask the care guide <MessageCircle size={15}/></button></div><div className="module-grid">{visibleModules.filter(item => item.id !== 'overview').map((item, index) => {const Icon = item.icon; return <button className={`module-card module-tone-${index % 4}`} key={item.id} onClick={() => item.id === 'check' ? openCheck() : item.id === 'screen' ? openScreen() : item.id === 'labs' ? openLabs() : navigate(item.id)}><span className="module-icon"><Icon size={19}/></span><span className="module-text"><b>{moduleLabel(item)}</b><small>{item.description}</small></span><ChevronRight size={17}/></button>;})}</div><div className="overview-lower"><article className="portal-card"><div className="overview-heading"><div><span className="section-kicker">WELLBEING SNAPSHOT</span><h2>Temperature log</h2></div><button className="button-text" onClick={() => navigate('tracker')}>Add an entry <Plus size={15}/></button></div>{entries.length ? <div className="mini-chart" role="img" aria-label="Recent temperature log chart">{entries.slice(0, 7).reverse().map(entry => <div key={entry.id}><span style={{ height: `${Math.min(100, Math.max(18, (Number(entry.temperature) - 34) * 12))}%` }}/><small>{entry.date.slice(5)}</small></div>)}</div> : <EmptyState text="Your temperature and symptom trend will appear after you log a check-in."/>}</article><article className="portal-card emergency-compact"><AlertTriangle size={19}/><span className="section-kicker">SAFETY FIRST</span><h2>Know when to seek urgent care.</h2><p>Breathing difficulty, seizure, confusion, or repeated vomiting need immediate medical attention.</p><button className="button-text" onClick={() => navigate('emergency')}>View emergency guide <ArrowRight size={15}/></button></article></div><p className="portal-disclaimer"><ShieldCheck size={15}/> Screening and symptom guidance are not diagnoses. Confirm concerns with a qualified clinician and an approved lab test.</p></>}</section>;
  }

  return <main className="patient-portal"><aside className="portal-sidebar"><div className="portal-nav-label">{account ? account.role === 'doctor' ? 'DOCTOR MENU' : account.role === 'tester' ? 'TESTER MENU' : 'PATIENT MENU' : 'PUBLIC TOOLS'}</div><nav>{(account ? visibleModules : modules.filter(item => ['labs', 'model'].includes(item.id))).map(item => { const Icon = item.icon; const active = current.id === item.id; return <button key={item.id} className={active ? 'active' : ''} onClick={() => item.id === 'check' ? openCheck() : item.id === 'screen' ? openScreen() : item.id === 'labs' ? openLabs() : navigate(item.id)}><Icon size={17}/><span>{moduleLabel(item)}</span></button>; })}{account && account.role === 'patient' && <button onClick={openChat}><MessageCircle size={17}/><span>Health chatbot</span></button>}</nav>{account ? <div className="portal-sidebar-bottom"><span className="portal-user-initial">{(account.name || 'P').slice(0, 1).toUpperCase()}</span><div><b>{account.name}</b><small>{account.email}</small></div><button aria-label="Sign out" onClick={logout}><ArrowRight size={16}/></button></div> : <button className="portal-login-link" onClick={openLogin}>Sign in to save your health records <ArrowRight size={14}/></button>}</aside><div className="portal-main"><MainContent/>{toast && <div className="portal-toast" role="status">{toast}</div>}</div></main>;
}

function ModelDetails() {
  const rows = [
    { label: 'Accuracy', validation: 97.56, test: 96.27 },
    { label: 'Sensitivity (recall)', validation: 95.12, test: 93.77 },
    { label: 'Specificity', validation: 98.86, test: 97.51 },
    { label: 'ROC AUC', validation: 99.37, test: 98.78 },
  ];
  const metricLines = rows.map((row, index) => {
    const x1 = 205, x2 = 405;
    const y1 = 225 - ((row.validation - 90) / 10) * 175;
    const y2 = 225 - ((row.test - 90) / 10) * 175;
    return <g key={row.label}><line x1={x1} y1={y1} x2={x2} y2={y2} className={`metric-line metric-line-${index}`}/><circle cx={x1} cy={y1} r="4" className={`metric-point metric-line-${index}`}/><circle cx={x2} cy={y2} r="4" className={`metric-point metric-line-${index}`}/></g>;
  });
  return <section className="portal-content model-details-page">
    <PageHeading title="Model details" detail="How the cell image classifier is trained, scores an image, and where it can make mistakes."/>
    <div className="model-detail-grid">
      <article className="portal-card model-wide"><h2>What the score means</h2><p>The network emits a raw score called a logit. A sigmoid converts it to a value from 0 to 1: <code>p = 1 / (1 + e⁻ᶻ)</code>. The interface displays this as a percentage for the <b>Parasitized class on this one cell crop</b>. It is a model score, not a calibrated clinical probability, parasite count, percentage of a whole smear, or patient infection probability.</p><p>The decision threshold is <b>0.3617</b>, selected on validation data to target at least 95% sensitivity. A score at or above it is flagged; below it is not flagged. Lowering the threshold can catch more positives but also increases false alarms.</p></article>
      <article className="portal-card"><h2>Training method</h2><p>Training minimizes binary cross-entropy with logits (<code>BCEWithLogitsLoss</code>). It penalizes incorrect class scores, with a stronger penalty for confident mistakes. AdamW updates the network weights using a learning rate of 0.001 and weight decay of 0.0001.</p><p>The saved checkpoint is the one with the lowest validation loss. The training script defaults to 6 epochs and batches of 64; the metrics file does not record if those defaults were changed for this artifact.</p></article>
      <article className="portal-card"><h2>How an image is analysed</h2><ol className="model-steps"><li>Decode PNG, JPEG, or WebP as RGB.</li><li>Resize to 64 × 64 pixels and scale channels from 0–255 to −1…+1.</li><li>Four convolution blocks learn local colour, texture, and shape patterns; each uses batch normalization and ReLU.</li><li>Three max-pooling steps reduce spatial size; global average pooling summarizes features.</li><li>Dropout is used during training. A linear layer produces the logit; sigmoid gives the displayed score.</li></ol><p>The model classifies the crop as a whole; it does not segment or count parasites.</p></article>
      <article className="portal-card"><h2>Network layout</h2><div className="model-architecture"><span>RGB 64×64</span><b>→</b><span>Conv 3→32</span><b>→</b><span>Conv 32→64</span><b>→</b><span>Conv 64→128</span><b>→</b><span>Conv 128→128</span><b>→</b><span>Global average pool</span><b>→</b><span>Dropout 0.3 + linear</span><b>→</b><span>Sigmoid score</span></div><p>Convolutions use 3×3 kernels. The first three blocks use 2×2 max pooling.</p></article>
      <article className="portal-card model-wide"><h2>Held-out evaluation</h2><p>27,558 labelled cell crops: 21,260 train, 3,239 validation, 3,059 test. Source-group split: 140 / 30 / 30 groups, seed 42. Each source group appears in only one split.</p><div className="metric-line-legend">{rows.map((row,index)=><span key={row.label}><i className={`metric-line-${index}`}/>{row.label}</span>)}</div><svg className="model-line-chart" viewBox="0 0 540 270" role="img" aria-label="Line chart comparing validation and test accuracy, sensitivity, specificity, and ROC AUC"><line x1="100" y1="50" x2="100" y2="225" className="chart-axis"/><line x1="100" y1="225" x2="470" y2="225" className="chart-axis"/><line x1="100" y1="137.5" x2="470" y2="137.5" className="chart-gridline"/><line x1="100" y1="50" x2="470" y2="50" className="chart-gridline"/><text x="56" y="229" className="chart-tick">90%</text><text x="56" y="141" className="chart-tick">95%</text><text x="50" y="54" className="chart-tick">100%</text>{metricLines}<text x="178" y="248" className="chart-tick">Validation</text><text x="382" y="248" className="chart-tick">Test</text></svg><div className="model-chart-values">{rows.map(row=><div key={row.label}><b>{row.label}</b><span>Validation {row.validation}%</span><span>Test {row.test}%</span></div>)}</div><p>Only this CNN model’s aggregate validation and test results are available. Raw epoch history and prediction scores were not saved, so a training-accuracy trend or ROC curve cannot be reconstructed from the current files.</p></article>
      <article className="portal-card"><h2>Test confusion matrix</h2><p>Threshold 0.3617 · 3,059 crops</p><div className="confusion-matrix"><span></span><b>Predicted negative</b><b>Predicted positive</b><b>Actual negative</b><strong>1,996<br/><small>True negative</small></strong><strong className="matrix-error">51<br/><small>False positive</small></strong><b>Actual positive</b><strong className="matrix-error">63<br/><small>False negative</small></strong><strong>949<br/><small>True positive</small></strong></div><p>False negatives are positive crops missed at this threshold. False positives are negative crops flagged for review.</p></article>
      <article className="portal-card"><h2>Derived test error measures</h2><div className="model-metrics"><span>False negative rate <b>6.23%</b></span><span>False positive rate <b>2.49%</b></span><span>Positive precision <b>94.90%</b></span><span>F1 score <b>94.33%</b></span></div><p>Calculated from saved test counts; these describe this dataset only and may not generalize to different microscopes, stains, cameras, or populations.</p></article>
      <article className="portal-card model-wide"><h2>Known limitations and error sources</h2><ul className="model-steps"><li>Cell-crop classifier: not designed for a full-slide image.</li><li>May miss parasites or flag artifacts, stain variation, blur, low resolution, or unusual cell appearances.</li><li>Dataset metrics do not establish clinical performance; no clinical validation is represented here.</li><li>Sigmoid scores are not calibrated probabilities and can be overconfident on unfamiliar images.</li><li>Does not estimate severity, parasite density, infection burden, species, or treatment.</li></ul><p>Research screening only. Confirm through a qualified laboratory professional and an approved malaria test.</p></article>
    </div>
  </section>;
}

function PageHeading({ title, detail }) { return <header className="portal-page-heading"><span className="section-kicker">PATIENT TOOLS</span><h1>{title}</h1><p>{detail}</p></header>; }
function EmptyState({ text }) { return <div className="portal-empty"><HeartPulse size={21}/><span>{text}</span></div>; }
