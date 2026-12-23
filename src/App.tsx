import { App as Native } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { MotionConfig } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Friends } from '@/screens/Friends';
import { Home } from '@/screens/Home';
import { Legal } from '@/screens/Legal';
import { Leaderboard } from '@/screens/Leaderboard';
import { Ranked, Room } from '@/screens/Online';
import { Profile } from '@/screens/Profile';
import { Rewards } from '@/screens/Rewards';
import { Rules } from '@/screens/Rules';
import { Settings } from '@/screens/Settings';
import { Table } from '@/screens/Table';
import { Tournament } from '@/screens/Tournament';
import { LevelUp } from '@/ui/LevelUp';
import { Turn } from '@/ui/Turn';
import { tableOf } from '@/game/tables';
import { useTable } from '@/store/game';
import { useLang } from '@/lib/i18n';
import { opened } from '@/lib/links';
import { hideBars } from '@/lib/screen';
import { countVisit } from '@/lib/visits';
import { keepInTouch, useProfile } from '@/store/profile';

export type Screen = 'home' | 'table' | 'room' | 'ranked' | 'profile' | 'settings' | 'leaderboard' | 'rewards' | 'friends' | 'tournament' | 'rules' | 'privacy' | 'terms';
/** A private room to open for a friend, or one they opened. */
export interface Invite { friend?: { id: string; name: string }; code?: string }

export function App() {
  const [screen, setScreen] = useState<Screen>(opened.room ? 'room' : opened.friend ? 'friends' : 'home');
  const loaded = useProfile((s) => s.loaded);
  const lang = useLang((s) => s.lang);
  const { playHouse, playOnline, practice, leave } = useTable.getState();
  const home = () => { setInvite(null); setScreen('home'); };
  const [invite, setInvite] = useState<Invite | null>(opened.room ? { code: opened.room } : null);
  const [tour, setTour] = useState<string | null>(null);
  useEffect(keepInTouch, []);
  useEffect(countVisit, []);
  useEffect(hideBars, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    // Android's back button. Mid-match it does nothing, so a match can't be lost by accident.
    const listener = Native.addListener('backButton', () => {
      if (screen === 'home') void Native.exitApp();
      else if (screen !== 'table' && !(screen === 'tournament' && tour)) setScreen('home');
    });
    return () => void listener.then((l) => l.remove());
  }, [screen, tour]);

  // A password reset link opens the app on the form for the new password.
  const recovering = useProfile((s) => s.recovering);
  useEffect(() => { if (recovering) setScreen('profile'); }, [recovering]);

  // The menus show the player's own table in the background.
  const tabletop = useProfile((s) => s.tabletop);
  useEffect(() => document.documentElement.style.setProperty('--table', `url('${tableOf(tabletop).src}')`), [tabletop]);

  if (!loaded) return null;
  const online = (id: string) => { playOnline(id); setScreen('table'); };
  const room = (to: Invite) => { setInvite(to); setScreen('room'); };
  return (
    <MotionConfig key={lang} reducedMotion="user">
      {screen === 'home' && <Home go={setScreen} openRoom={room} playHouse={async () => { await playHouse(useProfile.getState().difficulty); setScreen('table'); }} practice={() => { practice(useProfile.getState().difficulty); setScreen('table'); }} />}
      {screen === 'table' && <Table onLeave={() => { const next = tour && useTable.getState().mode === 'tournament'; leave(); if (next) setScreen('tournament'); else home(); }} />}
      {screen === 'room' && <Room invite={invite} onBack={home} onMatch={online} />}
      {screen === 'ranked' && <Ranked onBack={home} onMatch={online} onSignIn={() => setScreen('profile')} />}
      {screen === 'profile' && <Profile onBack={home} onSettings={() => setScreen('settings')} />}
      {screen === 'settings' && <Settings onBack={home} go={setScreen} />}
      {screen === 'leaderboard' && <Leaderboard onBack={home} />}
      {screen === 'rewards' && <Rewards onBack={home} />}
      {screen === 'friends' && <Friends onBack={home} onInvite={room} />}
      {screen === 'tournament' && <Tournament id={tour} onEnter={setTour} onBack={home} onMatch={online} />}
      {(screen === 'privacy' || screen === 'terms') && <Legal key={screen} page={screen} onBack={() => setScreen('settings')} />}
      {screen === 'rules' && <Rules onBack={home} />}
      <LevelUp />
      <Turn />
    </MotionConfig>
  );
}
