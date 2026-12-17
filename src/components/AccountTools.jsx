import { useState } from 'react';
import { getIdToken, reload, sendEmailVerification } from 'firebase/auth';
import { doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';

const button = 'text-sm rounded-xl bg-slate-900 px-4 py-2.5 font-semibold text-white disabled:opacity-50';
const secondary = 'text-sm rounded-xl border border-slate-300 px-4 py-2.5 font-semibold text-slate-800 disabled:opacity-50';

export function VerifyEmail() {
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    async function act(send) {
        setBusy(true);
        try {
            const user = auth.currentUser;
            await reload(user);
            if (user.emailVerified) {
                await getIdToken(user, true);
                window.location.reload();
                return;
            }
            if (send) await sendEmailVerification(user);
            setNotice(send ? 'Link sent. Check your inbox and spam folder, then return here.' : 'Your email is still unverified. Open the latest link and check again.');
        } catch (e) {
            setNotice(e.code === 'auth/too-many-requests' ? 'Please wait before requesting another link.' : 'Could not verify your email. Check your connection or sign in again.');
        } finally { setBusy(false); }
    }
    return <section className="p-5 bg-white border border-slate-200 rounded-2xl space-y-3">
        <h2 className="font-bold text-xl">Verify your email</h2>
        <p className="text-sm break-words">Confirm {auth.currentUser?.email} before creating a property or sending a private request. Existing buildings remain available.</p>
        <div className="flex gap-2 flex-wrap">
            <button type="button" disabled={busy} onClick={() => act(true)} className={button}>Send verification link</button>
            <button type="button" disabled={busy} onClick={() => act(false)} className={secondary}>Check verification</button>
        </div>
        {notice && <p role="status" className="text-sm">{notice}</p>}
    </section>;
}

export function Privacy() {
    return <details className="text-sm text-slate-600 mt-4">
        <summary className="cursor-pointer font-semibold">Privacy and storage</summary>
        <div className="mt-3 space-y-2 leading-relaxed">
            <p>Oak Lodge uses Firebase to store your profile, building details, tenant contacts, leases, bills, previous versions and support requests. Google reCAPTCHA may process device and activity signals to prevent abuse.</p>
            <p>Your data is restricted to your account and authorized service administrators. Only enter information you have permission to manage. Keep downloads private and sign out on shared devices.</p>
            <p>Removing a stay or bill keeps an earlier version. There is no scheduled expiry for saved records or backups. We cannot guarantee permanent availability. Keep your own exports.</p>
            <p>Sign in and open Account &amp; help to request access, correction, erasure or closure. An administrator reviews requests manually, including records in backups. A request alone does not erase anything.</p>
            <p>Google’s <a className="underline" href="https://policies.google.com/privacy">Privacy Policy</a> and <a className="underline" href="https://policies.google.com/terms">Terms of Service</a> apply to reCAPTCHA.</p>
        </div>
    </details>;
}

function RequestForm({ user }) {
    const [kind,setKind] = useState('Help');
    const [message,setMessage] = useState('');
    const [busy,setBusy] = useState(false);
    const [notice,setNotice] = useState('');
    const ref = doc(db,'support',user.uid);
    async function submit(event) {
        event.preventDefault();
        if (!message.trim()) return setNotice('Enter your request.');
        setBusy(true);
        try {
            await setDoc(ref,{ kind, message: message.trim(), submittedAt: serverTimestamp() });
            setNotice('Request saved for private review. No account or records were deleted.');
            setMessage('');
        } catch {
            setNotice('Request not saved. Check your connection, wait one minute and try again.');
        } finally { setBusy(false); }
    }
    async function check() {
        setBusy(true);
        try {
            const prior = (await getDocFromServer(ref)).data();
            setNotice(prior ? prior.kind + ' · ' + prior.submittedAt.toDate().toLocaleString() + ' · ' + prior.message : 'No request yet.');
        } catch { setNotice('Could not load your request.'); }
        finally { setBusy(false); }
    }
    return <form onSubmit={submit} className="space-y-3">
        <h3 className="font-bold">Private request</h3>
        <p className="text-sm">An administrator reviews your latest request. A new submission replaces it. Leave out passwords and tenant details.</p>
        <select className={secondary} aria-label="Request type" value={kind} onChange={e=>setKind(e.target.value)}>
            {['Help','Privacy','Close account'].map(k=><option key={k}>{k}</option>)}
        </select>
        <textarea className="block w-full rounded-xl border p-3" aria-label="Request details" maxLength={1500} value={message} required onChange={e=>setMessage(e.target.value)}/>
        {kind === 'Close account' && <label className="block text-sm"><input type="checkbox" required/> Request manual review of account closure. This does not delete saved data.</label>}
        <div className="flex gap-2 flex-wrap">
            <button className={button} disabled={busy}>Submit request</button>
            <button type="button" className={secondary} onClick={check} disabled={busy}>Show latest request</button>
        </div>
        <p role="status" className="text-sm break-words">{notice}</p>
    </form>;
}

export default function AccountTools({ user }) {
    const [expanded,setExpanded] = useState(false);
    return <details onToggle={e=>setExpanded(e.currentTarget.open)} className="mb-4 rounded-2xl bg-white border border-slate-200 p-4 text-slate-800">
        <summary className="font-semibold cursor-pointer text-sm">Account &amp; help</summary>
        <p className="my-3 text-sm break-all">{user.email}</p>
        {expanded && (user.emailVerified ? <RequestForm user={user}/> : <VerifyEmail/>)}
        <Privacy/>
    </details>;
}
