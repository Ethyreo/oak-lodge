import { Privacy } from './AccountTools';
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { doc, serverTimestamp, runTransaction } from 'firebase/firestore';

import { auth, db } from '../config/firebase';

function accountMessage(code) {
    if (code === 'auth/invalid-email') return 'Enter a valid email address.';
    if (code === 'auth/email-already-in-use') return 'An account already exists for that email. Sign in instead.';
    if (code === 'auth/weak-password') return 'Use at least 8 characters.';
    if (code === 'auth/operation-not-allowed') return 'Email sign-in is not turned on for this project yet.';
    if (code === 'auth/unauthorized-domain') return 'This browser address is not allowed to sign in yet.';
    if (code === 'auth/invalid-api-key' || String(code).includes('api-key')) return 'Sign-in could not reach the account service.';
    if (code === 'auth/too-many-requests') return 'Too many attempts. Wait a moment and try again.';
    return 'That email and password did not match.';
}

export default function AuthGate() {
    const [mode, setMode] = useState('sign-in');
    const [displayName, setDisplayName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);

    const submit = async (event) => {
        event.preventDefault();
        setError('');
        setNotice('');
        const trimmedEmail = email.trim();
        if (mode === 'create' && displayName.trim().length < 2) {
            setError('Enter your name.');
            return;
        }
        if (!trimmedEmail || !password) {
            setError('Enter your email and password.');
            return;
        }
        if (mode === 'create' && password.length < 8) {
            setError('Use at least 8 characters.');
            return;
        }

        setBusy(true);
        try {
            if (mode === 'create') {
                const credential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
                try {
                    const profile = doc(db, 'users', credential.user.uid);
                    await runTransaction(db, async transaction => {
                        if ((await transaction.get(profile)).exists()) return;
                        transaction.set(profile, {
                            displayName: displayName.trim(),
                            email: credential.user.email || trimmedEmail,
                            createdAt: serverTimestamp(),
                        });
                    });
                } catch {
                    if (auth.currentUser?.uid === credential.user.uid) await signOut(auth);
                    setError('The account was created, but the profile could not be saved. Sign in again.');
                    return;
                }
            } else {
                await signInWithEmailAndPassword(auth, trimmedEmail, password);
            }
        } catch (err) {
            setError(accountMessage(err.code));
        } finally {
            setBusy(false);
        }
    };

    const resetPassword = async () => {
        setError('');
        setNotice('');
        const trimmedEmail = email.trim();
        if (!trimmedEmail) {
            setError('Enter your email and we will send a reset link.');
            return;
        }
        setBusy(true);
        try {
            await sendPasswordResetEmail(auth, trimmedEmail);
            setNotice('If an account exists for that email, a reset link is on its way.');
        } catch (err) {
            if (err.code === 'auth/invalid-email') setError('Enter a valid email address.');
            else if (err.code === 'auth/too-many-requests') setError('Too many attempts. Wait a moment and try again.');
            else setError('Could not request a reset. Check your connection and try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div
            className="min-h-screen flex items-center justify-center p-6 sm:p-8 bg-slate-900 bg-cover bg-center bg-no-repeat relative"
            style={{ backgroundImage: 'radial-gradient(ellipse at top, #166065, #0f172a 70%)' }}
        >
            <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"></div>
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-sm bg-white/95 backdrop-blur-md rounded-[2rem] p-8 shadow-2xl relative overflow-hidden z-10"
            >
                <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-slate-200 via-slate-400 to-slate-200"></div>
                <div className="flex justify-center mb-8">
                    <div className="w-16 h-16 bg-slate-50 text-slate-800 rounded-2xl flex items-center justify-center shadow-sm border border-slate-100">
                        <img src="/oak.svg" alt="Oak Lodge" width="52" height="52" />
                    </div>
                </div>
                <div className="text-center mb-8">
                    <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                        {mode === 'create' ? 'Join Oak Lodge' : 'Oak Lodge'}
                    </h1>
                    <p className="text-sm text-slate-500 font-medium mt-2">
                        Oak Lodge is free. Manage up to three buildings with 80 units each. Your records sync to Firebase when you save. Internet access is required.
                    </p>
                </div>
                <form onSubmit={submit} className="space-y-3">
                    {mode === 'create' && (
                        <input
                            type="text" maxLength={79}
                            autoComplete="name"
                            value={displayName}
                            onChange={(event) => setDisplayName(event.target.value)}
                            placeholder="Your name"
                            aria-label="Your name"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-slate-400"
                        />
                    )}
                    <input
                        type="email" maxLength={199}
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="Email"
                        aria-label="Email"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-slate-400"
                    />
                    <input
                        type="password"
                        autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder="Password"
                        aria-label="Password"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-slate-400"
                    />
                    {error && <p className="text-sm text-rose-600">{error}</p>}
                    {notice && <p className="text-sm text-slate-600">{notice}</p>}
                    <button
                        type="submit"
                        disabled={busy}
                        className="w-full bg-slate-900 text-white font-bold py-3 rounded-xl disabled:opacity-60"
                    >
                        {busy ? 'Please wait' : mode === 'create' ? 'Create account' : 'Sign in'}
                    </button>
                </form>
                {mode === 'sign-in' && (
                    <button
                        type="button"
                        onClick={resetPassword}
                        disabled={busy}
                        className="w-full mt-4 text-sm font-semibold text-slate-500 disabled:opacity-60"
                    >
                        Forgot password?
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => {
                        setMode(mode === 'create' ? 'sign-in' : 'create');
                        setError('');
                        setNotice('');
                    }}
                    className="w-full mt-3 text-sm font-semibold text-slate-500"
                >
                    {mode === 'create' ? 'Already have an account? Sign in' : 'New here? Create an account'}
                </button>
                <Privacy/>
            </motion.div>
        </div>
    );
}
