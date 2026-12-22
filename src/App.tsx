import { App as Native } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { MotionConfig } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Home } from '@/screens/Home';
import { Leaderboard } from '@/screens/Leaderboard';
import { Ranked, Room } from '@/screens/Online';
import { Profile } from '@/screens/Profile';
import { Rules } from '@/screens/Rules';
import { Settings } from '@/screens/Settings';
import { Table } from '@/screens/Table';
import { tableOf } from '@/game/tables';
import { useTable } from '@/store/game';
import { useProfile } from '@/store/profile';

export type Screen = 'home' | 'table' | 'room' | 'ranked' | 'profile' | 'settings' | 'leaderboard' | 'rules';

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const loaded = useProfile((s) => s.loaded);
  const { playHouse, playOnline, leave } = useTable.getState();
  const home = () => setScreen('home');

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    // Android's back button. Mid-match it does nothing, so a match can't be lost by accident.
    const listener = Native.addListener('backButton', () => {
      if (screen === 'home') void Native.exitApp();
      else if (screen !== 'table') setScreen('home');
    });
    return () => void listener.then((l) => l.remove());
  }, [screen]);

  // The menus show the player's own table in the background.
  const tabletop = useProfile((s) => s.tabletop);
  useEffect(() => document.documentElement.style.setProperty('--table', `url('${tableOf(tabletop).src}')`), [tabletop]);

  if (!loaded) return null;
  const online = (id: string) => { playOnline(id); setScreen('table'); };
  return (
    <MotionConfig reducedMotion="user">
      {screen === 'home' && <Home go={setScreen} playHouse={() => { playHouse(useProfile.getState().difficulty); setScreen('table'); }} />}
      {screen === 'table' && <Table onLeave={() => { leave(); home(); }} />}
      {screen === 'room' && <Room onBack={home} onMatch={online} />}
      {screen === 'ranked' && <Ranked onBack={home} onMatch={online} onSignIn={() => setScreen('profile')} />}
      {screen === 'profile' && <Profile onBack={home} onSettings={() => setScreen('settings')} />}
      {screen === 'settings' && <Settings onBack={home} />}
      {screen === 'leaderboard' && <Leaderboard onBack={home} />}
      {screen === 'rules' && <Rules onBack={home} />}
    </MotionConfig>
  );
}
