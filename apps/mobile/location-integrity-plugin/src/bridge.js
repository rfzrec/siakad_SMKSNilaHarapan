import { registerPlugin } from '@capacitor/core';
const LocationIntegrity = registerPlugin('LocationIntegrity');
if (typeof window !== 'undefined') { window.Capacitor = window.Capacitor || {}; window.Capacitor.Plugins = window.Capacitor.Plugins || {}; window.Capacitor.Plugins.LocationIntegrity = LocationIntegrity; }
