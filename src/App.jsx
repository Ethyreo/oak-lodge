
import AccountTools from './components/AccountTools';
import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth } from './config/firebase';
import AuthGate from './components/AuthGate';
import BuildingManager from './components/BuildingManager';

function App() {
  const [account, setAccount] = useState(undefined);
  useEffect(() => {
    let active = true;
    let settled = false;

    const unsubscribe = onAuthStateChanged(auth, (next) => {
      settled = true;
      setAccount(next);
    });
    const timer = setTimeout(() => {
      if (!settled && active) setAccount(null);
    }, 4000);

    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  if (account === undefined) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-6">
        <Loader2 size={48} className="text-emerald-400 animate-spin mb-6" />
        <h2 className="text-xl font-bold text-white tracking-widest uppercase mb-2">Oak Lodge</h2>
        <p className="text-slate-400 font-medium text-sm text-center max-w-sm">Checking your sign-in.</p>
      </div>
    );
  }

  if (!account) {
    return <AuthGate />;
  }

  return (
    <div className="min-h-screen pb-24 bg-[#F8FAFC]">
      <header className="fixed top-0 inset-x-0 bg-white/80 backdrop-blur-md border-b border-slate-200 z-30 px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-widest uppercase text-slate-800">Oak Lodge</h1>
          <p className="text-xs text-slate-500 font-medium tracking-wider uppercase mt-0.5">Property Management</p>
        </div>
        <button
          type="button"
          onClick={() => signOut(auth)}
          className="text-sm font-semibold text-slate-600 border border-slate-200 rounded-xl px-3 py-2"
        >
          Sign out
        </button>
      </header>
        <main className="pt-24 px-4 sm:px-6 max-w-5xl mx-auto">
          <AccountTools key={'account-' + account.uid} user={account}/>

          <BuildingManager key={account.uid} uid={account.uid} verified={account.emailVerified} />
        </main>
    </div>
  );
}

export default App;
