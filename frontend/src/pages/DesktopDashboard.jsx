import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Home, Compass, Cpu, Activity, Settings, Menu, X, LogOut } from 'lucide-react';
import { GREENHOUSE_SECTIONS } from '../shared/constants';
import { DEFAULT_PHI_EXPECTATIONS } from '../shared/phiUtils';
import {
  isFirebaseEnabled, getTelemetryFromFirebase, updateOverrideInFirebase, selectCropInFirebase,
  getDashboardConfigFromFirebase, saveDashboardConfigKeyToFirebase
} from '../shared/firebaseService';

// Import Tab Components
import OverviewTab from '../components/dashboard/OverviewTab';
import MapTab from '../components/dashboard/MapTab';
import MonitorTab from '../components/dashboard/MonitorTab';
import GrowthTab from '../components/dashboard/GrowthTab';
import SettingsTab from '../components/dashboard/SettingsTab';

const fallbackCropProfiles = {
  lettuce: { phMin: 5.5, phMax: 6.5, ecMin: 1.2, ecMax: 1.8, tempMin: 18, tempMax: 24, ratioA: 2.0, ratioB: 2.0, maturityDays: 30 },
  pechay: { phMin: 6.0, phMax: 7.0, ecMin: 1.5, ecMax: 2.5, tempMin: 20, tempMax: 30, ratioA: 2.5, ratioB: 2.5, maturityDays: 25 },
  spinach: { phMin: 6.0, phMax: 6.8, ecMin: 1.8, ecMax: 2.3, tempMin: 15, tempMax: 20, ratioA: 1.8, ratioB: 1.8, maturityDays: 35 },
  basil: { phMin: 5.5, phMax: 6.5, ecMin: 1.0, ecMax: 1.6, tempMin: 20, tempMax: 28, ratioA: 1.8, ratioB: 1.8, maturityDays: 35 }
};

export default function DesktopDashboard({ onLogout }) {
  // --- System Live State (Fetched from Backend API) ---
  const [sensors, setSensors] = useState({
    ph: 6.2, ec: 1.5, waterTemp: 21.5, airTemp: 24.5, humidity: 62, waterLevel: 85
  });
  const [energy, setEnergy] = useState({
    batterySoC: 78, solarVoltage: 18.4, solarCurrent: 1250, solarPower: 23.0,
    loadVoltage: 12.1, loadCurrent: 890, loadPower: 10.8, gridActive: false,
    chargingState: 'solar', loadShedding: false, ina219: { busVoltage: 12.1, current: 890, power: 10.8, energyToday: 0.124 }
  });
  const [dosing, setDosing] = useState({
    nutrientA_ml: 2.4, nutrientB_ml: 1.8, phUp_ml: 0.0, phDown_ml: 0.6,
    mlpConfidence: 94.2, lastInference: new Date().toISOString(), manualOverride: false,
    lastPumped: {
      nutrientA: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
      nutrientB: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
      phUp: new Date(Date.now() - 135 * 60 * 1000).toISOString(),
      phDown: new Date(Date.now() - 38 * 60 * 1000).toISOString()
    }
  });
  const [overrides, setOverrides] = useState({
    waterPump: true, growLights: true, exhaustFan: false, dosingPumps: true
  });
  const [activeCrop, setActiveCrop] = useState('lettuce');
  const [activeStage, setActiveStage] = useState('Vegetative');
  const [cropProfile, setCropProfile] = useState(null);
  const [history, setHistory] = useState([]);
  const [connected, setConnected] = useState(true);
  // Live pumping activity logs (from Firebase or local simulator)
  const [pumpingLogs, setPumpingLogs] = useState([]);
  // Historical sensor readings logs (never overwrite or delete previous readings)
  const [sensorLogs, setSensorLogs] = useState(() => {
    try {
      const saved = localStorage.getItem('hydrosmart_sensor_history_log');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  // Per-pump independent last-activated timestamps (ISO string or null)
  const [pumpTimestamps, setPumpTimestamps] = useState({
    nutrientA: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    nutrientB: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    phUp: new Date(Date.now() - 135 * 60 * 1000).toISOString(),
    phDown: new Date(Date.now() - 38 * 60 * 1000).toISOString()
  });


  // --- Scheduler & Settings Integration (from Mobile) ---
  const [selectedCropTab, setSelectedCropTab] = useState('lettuce');
  const [wateringDays, setWateringDays] = useState({
    M: true, T: false, W: true, T2: false, F: true, S: false, S2: false
  });
  const [wateringMode, setWateringMode] = useState('scheduled'); // 'auto', 'scheduled', 'manual'
  const [waterVolume, setWaterVolume] = useState(1500); // volume in mL
  const [wateringSlots, setWateringSlots] = useState([
    { id: 1, name: 'Morning Cycle', time: '07:00', duration: 15, volume: 1500, active: true },
    { id: 2, name: 'Evening Cycle', time: '17:00', duration: 15, volume: 1500, active: true }
  ]);
  const [isWateringNow, setIsWateringNow] = useState(false);
  const [manualTimeLeft, setManualTimeLeft] = useState(0);
  const [criticalAlerts, setCriticalAlerts] = useState(true);
  const [energySaver, setEnergySaver] = useState(false);
  const [dashboardTheme, setDashboardTheme] = useState(() => {
    return localStorage.getItem('hydrosmart_theme') || 'light';
  });

  const handleThemeChange = (newTheme) => {
    setDashboardTheme(newTheme);
    localStorage.setItem('hydrosmart_theme', newTheme);
  };

  // --- Dynamic Greenhouse Sections State (User Editable) ---
  const [greenhouseSections, setGreenhouseSections] = useState(() => {
    try {
      const saved = localStorage.getItem('hydrosmart_greenhouse_sections');
      return saved ? JSON.parse(saved) : GREENHOUSE_SECTIONS;
    } catch (e) {
      return GREENHOUSE_SECTIONS;
    }
  });
  const hasHydratedConfigRef = useRef(false);
  const [overviewMapImage, setOverviewMapImage] = useState(() => {
    try {
      return localStorage.getItem('hydrosmart_map_bg_image') || '/images/hydro-bg.jpg';
    } catch (e) {
      return '/images/hydro-bg.jpg';
    }
  });

  // Hydrate shared cross-device config from Firebase /dashboard_config on mount
  useEffect(() => {
    let mounted = true;
    getDashboardConfigFromFirebase().then((cfg) => {
      if (!mounted) return;
      if (cfg) {
        if (Array.isArray(cfg.greenhouse_sections) && cfg.greenhouse_sections.length > 0) {
          setGreenhouseSections(cfg.greenhouse_sections);
          try {
            localStorage.setItem('hydrosmart_greenhouse_sections', JSON.stringify(cfg.greenhouse_sections));
          } catch (e) {}
        }
        if (Array.isArray(cfg.bay_weekly_growth) && cfg.bay_weekly_growth.length > 0) {
          try {
            localStorage.setItem('hydrosmart_bay_weekly_growth', JSON.stringify(cfg.bay_weekly_growth));
          } catch (e) {}
        }
        if (Array.isArray(cfg.map_history) && cfg.map_history.length > 0) {
          try {
            localStorage.setItem('hydrosmart_map_history', JSON.stringify(cfg.map_history));
          } catch (e) {}
          const activeId = cfg.active_map_id && cfg.map_history.some(m => m.id === cfg.active_map_id)
            ? cfg.active_map_id
            : cfg.map_history[0].id;
          const activeEntry = cfg.map_history.find(m => m.id === activeId) || cfg.map_history[0];
          try {
            localStorage.setItem('hydrosmart_active_map_id', activeId);
          } catch (e) {}
          if (activeEntry?.image) {
            setOverviewMapImage(activeEntry.image);
            try {
              if (activeEntry.image === '/images/hydro-bg.jpg') {
                localStorage.removeItem('hydrosmart_map_bg_image');
              } else {
                localStorage.setItem('hydrosmart_map_bg_image', activeEntry.image);
              }
            } catch (e) {}
          }
        }
        if (cfg.settings && typeof cfg.settings === 'object') {
          if (typeof cfg.settings.ownerPhone === 'string') setOwnerPhone(cfg.settings.ownerPhone);
          if (typeof cfg.settings.smsWebhookUrl === 'string') setSmsWebhookUrl(cfg.settings.smsWebhookUrl);
          if (Number.isFinite(Number(cfg.settings.waterThresholdPct))) setWaterThresholdPct(Number(cfg.settings.waterThresholdPct));
          if (Number.isFinite(Number(cfg.settings.tankFullHeightCm))) setTankFullHeightCm(Number(cfg.settings.tankFullHeightCm));
          if (typeof cfg.settings.criticalAlerts === 'boolean') setCriticalAlerts(cfg.settings.criticalAlerts);
          if (typeof cfg.settings.energySaver === 'boolean') setEnergySaver(cfg.settings.energySaver);
        }
        if (cfg.phi_expectations && typeof cfg.phi_expectations === 'object') {
          setPhiExpectations(cfg.phi_expectations);
          try { localStorage.setItem('hydrosmart_phi_expectations', JSON.stringify(cfg.phi_expectations)); } catch (e) {}
        }
        if (Array.isArray(cfg.bay_update_logs)) {
          setBayUpdateLogs(cfg.bay_update_logs);
          try { localStorage.setItem('hydrosmart_bay_update_logs', JSON.stringify(cfg.bay_update_logs)); } catch (e) {}
        }
      }
      hasHydratedConfigRef.current = true;
    });
    return () => { mounted = false; };
  }, []);

  const [phiExpectations, setPhiExpectations] = useState(() => {
    try {
      const saved = localStorage.getItem('hydrosmart_phi_expectations');
      if (saved) { const parsed = JSON.parse(saved); if (parsed && typeof parsed === 'object') return parsed; }
    } catch (e) {}
    return DEFAULT_PHI_EXPECTATIONS;
  });

  useEffect(() => {
    if (!hasHydratedConfigRef.current) return;
    const timer = setTimeout(() => {
      saveDashboardConfigKeyToFirebase('phi_expectations', phiExpectations);
    }, 450);
    return () => clearTimeout(timer);
  }, [phiExpectations]);

  const [bayUpdateLogs, setBayUpdateLogs] = useState(() => {
    try {
      const saved = localStorage.getItem('hydrosmart_bay_update_logs');
      if (saved) { const parsed = JSON.parse(saved); if (Array.isArray(parsed)) return parsed; }
    } catch (e) {}
    return [];
  });

  useEffect(() => {
    if (!hasHydratedConfigRef.current) return;
    const timer = setTimeout(() => {
      saveDashboardConfigKeyToFirebase('bay_update_logs', bayUpdateLogs);
    }, 450);
    return () => clearTimeout(timer);
  }, [bayUpdateLogs]);

  const updateBayUpdateLog = (logId, newIsoTimestamp) => {
    const parsed = new Date(newIsoTimestamp);
    if (Number.isNaN(parsed.getTime())) return;
    setBayUpdateLogs(prevLogs => {
      const updated = prevLogs
        .map(log => log.id === logId ? {
          ...log,
          timestamp: parsed.toISOString(),
          label: parsed.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
        } : log)
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
      try { localStorage.setItem('hydrosmart_bay_update_logs', JSON.stringify(updated)); } catch (e) {}
      return updated;
    });
  };

  const deleteBayUpdateLog = (logId) => {
    setBayUpdateLogs(prevLogs => {
      const updated = prevLogs.filter(log => log.id !== logId);
      try { localStorage.setItem('hydrosmart_bay_update_logs', JSON.stringify(updated)); } catch (e) {}
      return updated;
    });
  };

  // Sync greenhouseSections changes to Firebase /dashboard_config/greenhouse_sections
  useEffect(() => {
    if (!hasHydratedConfigRef.current) return;
    const timer = setTimeout(() => {
      saveDashboardConfigKeyToFirebase('greenhouse_sections', greenhouseSections);
    }, 450);
    return () => clearTimeout(timer);
  }, [greenhouseSections]);

  const updateGreenhouseSection = (id, updatedFields, source = 'Manual Update') => {
    setGreenhouseSections(prev => {
      const prevBay = prev.find(s => s.id === id);
      const next = prev.map(s => s.id === id ? { ...s, ...updatedFields } : s);
      try {
        localStorage.setItem('hydrosmart_greenhouse_sections', JSON.stringify(next));
      } catch (e) {}
      if (prevBay) {
        const nextBay = next.find(s => s.id === id);
        const trackedFields = [
          ['name', 'Bay Name', ''],
          ['cropKey', 'Crop', ''],
          ['stage', 'Stage', ''],
          ['plantHeight', 'Height', ' cm'],
          ['leafCount', 'Leaves', ' leaves'],
          ['baseHealth', 'Health', '%'],
          ['plantedDate', 'Planted Date', '']
        ];
        const changes = [];
        trackedFields.forEach(([key, label, unit]) => {
          if (updatedFields[key] !== undefined && String(prevBay[key] ?? '') !== String(nextBay[key] ?? '')) {
            changes.push(label + ': ' + (prevBay[key] ?? '—') + unit + ' → ' + (nextBay[key] ?? '—') + unit);
          }
        });
        if (changes.length > 0 || updatedFields.lastRecordedAt) {
          const now = new Date();
          const entry = {
            id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
            timestamp: now.toISOString(),
            label: now.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
            bayId: nextBay.id,
            bayName: nextBay.name || ('Bay ' + nextBay.id),
            cropKey: nextBay.cropKey,
            stage: nextBay.stage,
            plantHeight: Number(nextBay.plantHeight) || 0,
            leafCount: Number(nextBay.leafCount) || 0,
            health: Number(nextBay.baseHealth ?? nextBay.health) || 0,
            source,
            changes: changes.length > 0 ? changes : ['Recorded bay snapshot']
          };
          setBayUpdateLogs(prevLogs => {
            const updatedLogs = [entry, ...prevLogs].slice(0, 200);
            try { localStorage.setItem('hydrosmart_bay_update_logs', JSON.stringify(updatedLogs)); } catch (e) {}
            return updatedLogs;
          });
        }
      }
      return next;
    });
  };

  // --- Editable Owner Info States ---
  const [ownerName, setOwnerName] = useState(' Rene Baterbonia');
  const [ownerRole, setOwnerRole] = useState('Owner & Smart Farm Lead');
  const [isEditingOwner, setIsEditingOwner] = useState(false);
  const [ownerAvatar, setOwnerAvatar] = useState('/images/cat1.jpg');
  const [ownerPhone, setOwnerPhone] = useState(() => {
    try {
      return localStorage.getItem('hydrosmart_owner_phone') || '+63 917 123 4567';
    } catch (e) {
      return '+63 917 123 4567';
    }
  });
  const [ownerEmail, setOwnerEmail] = useState('rene.baterbonia@gmail.com');
  const [farmLocation, setFarmLocation] = useState('Muntinlupa City, Philippines');

  // --- SMS Alert Webhook & Threshold State ---
  const [smsWebhookUrl, setSmsWebhookUrl] = useState(() => {
    try {
      return localStorage.getItem('hydrosmart_sms_webhook_url') || '';
    } catch (e) {
      return '';
    }
  });
  const [waterThresholdPct, setWaterThresholdPct] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('hydrosmart_water_threshold_pct'));
      return Number.isFinite(saved) && saved > 0 ? saved : 20;
    } catch (e) {
      return 20;
    }
  });
  const [tankFullHeightCm, setTankFullHeightCm] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('hydrosmart_tank_full_cm'));
      return Number.isFinite(saved) && saved > 0 ? saved : 30;
    } catch (e) {
      return 30;
    }
  });
  const [smsAlertLogs, setSmsAlertLogs] = useState(() => {
    try {
      const saved = localStorage.getItem('hydrosmart_sms_alert_logs');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });
  const lastSmsTriggerRef = useRef({ signature: '', timestamp: 0 });

  useEffect(() => {
    try { localStorage.setItem('hydrosmart_owner_phone', ownerPhone); } catch (e) {}
  }, [ownerPhone]);

  useEffect(() => {
    try { localStorage.setItem('hydrosmart_sms_webhook_url', smsWebhookUrl); } catch (e) {}
  }, [smsWebhookUrl]);

  useEffect(() => {
    try { localStorage.setItem('hydrosmart_water_threshold_pct', String(waterThresholdPct)); } catch (e) {}
  }, [waterThresholdPct]);

  useEffect(() => {
    try { localStorage.setItem('hydrosmart_tank_full_cm', String(tankFullHeightCm)); } catch (e) {}
  }, [tankFullHeightCm]);

  // Sync shared alert/threshold settings to Firebase /dashboard_config/settings
  useEffect(() => {
    if (!hasHydratedConfigRef.current) return;
    const timer = setTimeout(() => {
      saveDashboardConfigKeyToFirebase('settings', {
        ownerPhone,
        smsWebhookUrl,
        waterThresholdPct,
        tankFullHeightCm,
        criticalAlerts,
        energySaver
      });
    }, 450);
    return () => clearTimeout(timer);
  }, [ownerPhone, smsWebhookUrl, waterThresholdPct, tankFullHeightCm, criticalAlerts, energySaver]);

  const dispatchSmsAlert = useCallback(async ({ reasons, waterLevelPct, missingFields = [], isTest = false, customMessage = null }) => {
    if (!ownerPhone || !ownerPhone.trim()) return null;

    let message = customMessage;
    if (!message) {
      if (isTest) {
        message = `[HydroSmart Test] SMS alert connected for ${farmLocation}. Low water threshold: ${waterThresholdPct}%.`;
      } else {
        const parts = [];
        if (reasons.includes('low_water_level')) {
          parts.push(`LOW WATER LEVEL (${Math.round(waterLevelPct)}% <= ${waterThresholdPct}%)`);
        }
        if (reasons.includes('incomplete_firebase_readings')) {
          const missingText = missingFields.length > 0 ? `missing: ${missingFields.join(', ')}` : 'no latest reading';
          parts.push(`INCOMPLETE FIREBASE READINGS (${missingText})`);
        }
        message = `[HydroSmart Alert] ${parts.join(' & ')}. Please check your hydroponic system.`;
      }
    }

    try {
      const res = await fetch('/api/alerts/sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: ownerPhone.trim(),
          message,
          webhookUrl: smsWebhookUrl.trim(),
          reasons,
          waterLevelPct: waterLevelPct !== null && waterLevelPct !== undefined ? Math.round(waterLevelPct * 10) / 10 : null,
          missingFields,
          isTest
        })
      });
      const result = await res.json().catch(() => null);
      if (result?.logEntry) {
        setSmsAlertLogs(prev => {
          const next = [result.logEntry, ...prev.slice(0, 29)];
          try { localStorage.setItem('hydrosmart_sms_alert_logs', JSON.stringify(next)); } catch (e) {}
          return next;
        });
      }
      return result;
    } catch (e) {
      return null;
    }
  }, [ownerPhone, smsWebhookUrl, waterThresholdPct, farmLocation]);

  // --- UI Presentation State ---
  const [desktopTab, setDesktopTab] = useState('overview'); // 'overview' or 'map'
  const [isNavOpen, setIsNavOpen] = useState(false);

  // Selected Greenhouse Section
  const [activeSectionId, setActiveSectionId] = useState(3);

  // Dynamic Clock
  const [currentTime, setCurrentTime] = useState(new Date());

  // Helper to determine if task scheduled time has passed
  const checkIsTaskTimePassed = (timeStr, now = new Date()) => {
    if (!timeStr) return false;
    try {
      const parts = timeStr.split('-');
      const endStr = (parts[parts.length - 1] || parts[0]).trim();
      const match = endStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (!match) return false;
      let [_, hStr, mStr, meridiem] = match;
      let hours = parseInt(hStr, 10);
      const minutes = parseInt(mStr, 10);
      if (meridiem.toUpperCase() === 'PM' && hours < 12) hours += 12;
      if (meridiem.toUpperCase() === 'AM' && hours === 12) hours = 0;

      const targetTime = new Date(now);
      targetTime.setHours(hours, minutes, 0, 0);
      return now.getTime() >= targetTime.getTime();
    } catch (e) {
      return false;
    }
  };

  // Initial Task checklist state (with auto-completed check)
  const [tasks, setTasks] = useState(() => {
    const initialList = [
      { id: 1, title: 'pH Probe Calibration', desc: 'Recalibrate sensor using pH 4.01 and 7.00 solutions', time: '07:00 AM - 07:30 AM', completed: false },
      { id: 2, title: 'Fertilizing', desc: 'Apply organic fertilizer to base of plants. Quantity: 50g per plant', time: '08:00 AM - 08:30 AM', completed: true },
      { id: 3, title: 'Plant Inspection', desc: 'Check leaves for any signs of pests or yellowing', time: '10:00 AM - 11:00 AM', completed: false },
      { id: 4, title: 'Soil Aeration', desc: 'Loosen soil around the roots', time: '02:00 PM - 03:00 PM', completed: false }
    ];
    const now = new Date();
    return initialList.map(task => {
      const passed = checkIsTaskTimePassed(task.time, now);
      return {
        ...task,
        completed: passed ? true : task.completed,
        autoCompleted: passed
      };
    });
  });

  // Automatically update and check off completed tasks as time passes
  useEffect(() => {
    setTasks(prevTasks => {
      let changed = false;
      const nextTasks = prevTasks.map(t => {
        const passed = checkIsTaskTimePassed(t.time, currentTime);
        if (passed && !t.completed) {
          changed = true;
          return { ...t, completed: true, autoCompleted: true };
        }
        return t;
      });
      return changed ? nextTasks : prevTasks;
    });
  }, [currentTime]);

  // --- Clock Trigger ---
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // --- API Polling ---
  const fetchData = useCallback(async () => {
    try {
      const firebaseActive = isFirebaseEnabled();
      let firebaseData = null;
      let data = null;
      if (firebaseActive) {
        firebaseData = await getTelemetryFromFirebase();
        data = firebaseData;
      }
      if (!data) {
        // Fallback to local API simulator so dashboard remains responsive
        const res = await fetch('/api/telemetry');
        if (res.ok) {
          data = await res.json();
        }
      }
      if (!data) throw new Error("Could not retrieve telemetry");

      // Evaluate SMS alert conditions: ONLY low water level (<= threshold%) or incomplete Firebase readings or both
      const rawWater = Number(data.sensors?.waterLevel);
      const waterLevelPct = Number.isFinite(rawWater)
        ? (firebaseActive ? Math.max(0, Math.min(100, (rawWater / Math.max(1, tankFullHeightCm)) * 100)) : rawWater)
        : null;
      const isWaterLow = waterLevelPct !== null && waterLevelPct <= waterThresholdPct;
      const missingFields = firebaseActive
        ? (firebaseData?.readingCompleteness?.missingFields || ['pH', 'TDS_ppm', 'Water_Temp_C', 'Water_Level_cm', 'Air_Temp_C', 'Humidity_percent'])
        : [];
      const isFirebaseIncomplete = firebaseActive && (!firebaseData || !firebaseData.readingCompleteness?.isComplete);

      const alertReasons = [];
      if (isWaterLow) alertReasons.push('low_water_level');
      if (isFirebaseIncomplete) alertReasons.push('incomplete_firebase_readings');

      if (criticalAlerts && alertReasons.length > 0) {
        const signature = `${alertReasons.join('+')}:${missingFields.join(',')}`;
        const nowMs = Date.now();
        const cooldownMs = 15 * 60 * 1000; // 15 minutes cooldown per alert condition
        if (
          lastSmsTriggerRef.current.signature !== signature ||
          nowMs - lastSmsTriggerRef.current.timestamp >= cooldownMs
        ) {
          lastSmsTriggerRef.current = { signature, timestamp: nowMs };
          dispatchSmsAlert({ reasons: alertReasons, waterLevelPct, missingFields });
        }
      } else if (alertReasons.length === 0) {
        lastSmsTriggerRef.current.signature = '';
      }

      setSensors(data.sensors);
      setEnergy(data.energy);
      setDosing(data.dosing);
      setOverrides(data.overrides);
      setActiveCrop(data.activeCrop);
      setActiveStage(data.activeStage);
      setCropProfile(data.cropProfile || fallbackCropProfiles[data.activeCrop || 'lettuce']);
      setHistory(data.history || []);
      setConnected(true);

      // Update pumping logs (Firebase: real events; local: simulated)
      if (data.pumpingLogs && data.pumpingLogs.length > 0) {
        setPumpingLogs(data.pumpingLogs);
      }

      // Update per-pump independent timestamps from Firebase pump_events or local dosing.lastPumped
      if (data.pumpTimestamps) {
        setPumpTimestamps(prev => ({
          nutrientA: data.pumpTimestamps.nutrientA || prev.nutrientA,
          nutrientB: data.pumpTimestamps.nutrientB || prev.nutrientB,
          phUp:      data.pumpTimestamps.phUp      || prev.phUp,
          phDown:    data.pumpTimestamps.phDown    || prev.phDown
        }));
      } else if (data.dosing?.lastPumped) {
        // Local simulator: pick up per-pump timestamps from dosing.lastPumped
        setPumpTimestamps(prev => ({
          nutrientA: data.dosing.lastPumped.nutrientA || prev.nutrientA,
          nutrientB: data.dosing.lastPumped.nutrientB || prev.nutrientB,
          phUp:      data.dosing.lastPumped.phUp      || prev.phUp,
          phDown:    data.dosing.lastPumped.phDown    || prev.phDown
        }));
      }
      // Update historical sensor logs — preserve every reading without overwriting
      if (data.sensorLogs && data.sensorLogs.length > 0) {
        setSensorLogs(prev => {
          const merged = [...data.sensorLogs];
          const existingIds = new Set(data.sensorLogs.map(l => l.id || l.timestamp));
          prev.forEach(item => {
            const id = item.id || item.timestamp;
            if (!existingIds.has(id)) merged.push(item);
          });
          merged.sort((a, b) => b.timestamp - a.timestamp);
          try { localStorage.setItem('hydrosmart_sensor_history_log', JSON.stringify(merged.slice(0, 500))); } catch (e) {}
          return merged;
        });
      } else if (data.sensors) {
        setSensorLogs(prev => {
          const now = Date.now();
          // Check if latest item is within 2s to avoid identical duplicates
          // Record sensor history every 1 minute (60,000ms) instead of every few seconds
          if (prev.length > 0 && now - prev[0].timestamp < 60000) return prev;
          const newEntry = {
            id: `sensor-${now}`,
            timestamp: now,
            date: new Date(now).toISOString().slice(0, 10),
            time: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            ph: data.sensors.ph,
            tds: data.sensors.tds,
            ec: data.sensors.ec,
            waterTemp: data.sensors.waterTemp,
            waterLevel: data.sensors.waterLevel,
            airTemp: data.sensors.airTemp,
            humidity: data.sensors.humidity
          };
          const next = [newEntry, ...prev.slice(0, 499)];
          try { localStorage.setItem('hydrosmart_sensor_history_log', JSON.stringify(next)); } catch (e) {}
          return next;
        });
      }
    } catch (e) {
      setConnected(false);
    }
  }, [criticalAlerts, tankFullHeightCm, waterThresholdPct, dispatchSmsAlert]);


  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 2500);
    return () => clearInterval(interval);
  }, [fetchData]);

  // --- API Interactive Actions ---
  const selectCrop = async (crop) => {
    try {
      if (isFirebaseEnabled()) {
        await selectCropInFirebase(crop, activeStage);
      }
      await fetch('/api/crop-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ crop, stage: activeStage })
      });
      setActiveCrop(crop);
    } catch (e) { /* swallow */ }
  };

  // --- Watering Scheduler Actions ---
  const addWateringSlot = () => {
    const nextId = wateringSlots.length > 0 ? Math.max(...wateringSlots.map(s => s.id)) + 1 : 1;
    const newSlot = {
      id: nextId,
      name: `Cycle ${nextId}`,
      time: '12:00',
      duration: 10,
      volume: 1000,
      active: true
    };
    setWateringSlots([...wateringSlots, newSlot]);
  };

  const updateSlotField = (id, field, value) => {
    setWateringSlots(prev => prev.map(s => s.id === id ? { ...s, [field]: value } : s));
  };

  const deleteWateringSlot = (id) => {
    setWateringSlots(prev => prev.filter(s => s.id !== id));
  };

  const triggerManualWater = async () => {
    setIsWateringNow(true);
    setManualTimeLeft(10);

    // Turn ON physical ESP32 pump relay
    try {
      if (USE_FIREBASE) {
        await updateOverrideInFirebase('waterPump', true);
      } else {
        await fetch('/api/override', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device: 'waterPump', state: true })
        });
      }
      setOverrides(prev => ({ ...prev, waterPump: true }));
    } catch (e) {
      console.error("Failed to turn on water pump:", e);
    }
  };

  useEffect(() => {
    if (manualTimeLeft <= 0) return;

    const interval = setInterval(async () => {
      setManualTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          setIsWateringNow(false);
          // Turn OFF physical pump
          if (USE_FIREBASE) {
            updateOverrideInFirebase('waterPump', false).then(() => {
              setOverrides(prevOverrides => ({ ...prevOverrides, waterPump: false }));
            }).catch(err => console.error("Failed to turn off water pump:", err));
          } else {
            fetch('/api/override', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ device: 'waterPump', state: false })
            }).then(() => {
              setOverrides(prevOverrides => ({ ...prevOverrides, waterPump: false }));
            }).catch(err => console.error("Failed to turn off water pump:", err));
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [manualTimeLeft]);

  const getNextWateringText = () => {
    if (wateringMode === 'auto') {
      return 'Automatic (Sensor Controlled)';
    }
    if (wateringMode === 'manual') {
      return 'Manual Overrides Enabled';
    }

    const activeSlots = wateringSlots.filter(s => s.active);
    if (activeSlots.length === 0) return 'No cycles scheduled';

    const sorted = [...activeSlots].sort((a, b) => a.time.localeCompare(b.time));
    const now = new Date();
    const currentHourMin = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let nextSlot = sorted.find(s => s.time.localeCompare(currentHourMin) > 0);
    let isTomorrow = false;

    if (!nextSlot) {
      nextSlot = sorted[0];
      isTomorrow = true;
    }

    const [h, m] = nextSlot.time.split(':').map(Number);
    const displayHour = h % 12 === 0 ? 12 : h % 12;
    const ampm = h >= 12 ? 'PM' : 'AM';
    const timeStr = `${displayHour}:${String(m).padStart(2, '0')} ${ampm}`;

    return `${isTomorrow ? 'Tomorrow' : 'Today'} at ${timeStr} (${nextSlot.volume}mL)`;
  };

  // --- UI Helpers ---
  const toggleTask = (id) => {
    setTasks(prev => prev.map(t => t.id === id ? { ...t, completed: !t.completed } : t));
  };

  const getCompletedTasksCount = () => tasks.filter(t => t.completed).length;

  const getSectionHealthColor = (health) => {
    if (health >= 90) return 'good';
    if (health >= 70) return 'warning';
    return 'critical';
  };

  const getSectionSensors = (sectionId) => {
    const seed = sectionId * 1.5;
    const ecVal = +(sensors.ec + (Math.cos(seed) * 0.1)).toFixed(2);
    const tdsVal = Math.round(ecVal * 500);
    return {
      ph: +(sensors.ph + (Math.sin(seed) * 0.15)).toFixed(1),
      ec: ecVal,
      tds: tdsVal,
      humidity: Math.round(sensors.humidity + (Math.cos(seed) * 4)),
      waterLevel: Math.round(sensors.waterLevel + (Math.sin(seed * 2) * 3)),
      temperature: +(sensors.waterTemp + (Math.cos(seed * 1.5) * 1.2)).toFixed(1)
    };
  };

  const activeSectionData = greenhouseSections.find(s => s.id === activeSectionId) || greenhouseSections[0];
  const activeSectionSensors = activeSectionData ? getSectionSensors(activeSectionData.id) : null;

  return (
    <div className={`app-container ${dashboardTheme === 'dark' ? 'phone-dark-mode' : ''}`}>
      {/* ── HEADER ── */}
      <header className="app-header">
        <button className="mobile-menu-toggle" type="button" aria-label={isNavOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={isNavOpen} onClick={() => setIsNavOpen(open => !open)}>{isNavOpen ? <X size={22} /> : <Menu size={22} />}</button>
        <div className="header-left">
          <img src="/logo.png" alt="Hydrosmart Logo" style={{ height: '46px', width: 'auto', marginRight: '8px', objectFit: 'contain' }} />
          <h1 className="brand-name">HydroSmart</h1>
        </div>

        <div className="header-right">
          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
            {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}
          </span>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                background: 'var(--bg-card)',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              <LogOut size={14} />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </header>
      {isNavOpen && <button className="mobile-nav-backdrop" type="button" aria-label="Close navigation" onClick={() => setIsNavOpen(false)} />}

      {/* ── DESKTOP DASHBOARD MODE ── */}
      <div className="desktop-layout">
        {/* Sidebar */}
        <nav className={`desktop-sidebar ${isNavOpen ? 'is-open' : ''}`} aria-label="Dashboard navigation">
          <button
            className={`sidebar-nav-item ${desktopTab === 'overview' ? 'active' : ''}`}
            onClick={() => { setDesktopTab('overview'); setIsNavOpen(false); }}
            title="Overview Dashboard" aria-label="Overview Dashboard"
          >
            <Home size={20} />
          </button>
          <button
            className={`sidebar-nav-item ${desktopTab === 'map' ? 'active' : ''}`}
            onClick={() => { setDesktopTab('map'); setIsNavOpen(false); }}
            title="Greenhouse Section Map" aria-label="Greenhouse Section Map"
          >
            <Compass size={20} />
          </button>
          <div className="sidebar-divider" />
          <button
            className={`sidebar-nav-item ${desktopTab === 'monitor' ? 'active' : ''}`}
            onClick={() => { setDesktopTab('monitor'); setIsNavOpen(false); }}
            title="Watering & Device Monitor" aria-label="Watering & Device Monitor"
          >
            <Cpu size={20} />
          </button>
          <button
            className={`sidebar-nav-item ${desktopTab === 'growth' ? 'active' : ''}`}
            onClick={() => { setDesktopTab('growth'); setIsNavOpen(false); }}
            title="Analytics & Growth Track" aria-label="Analytics & Growth Track"
          >
            <Activity size={20} />
          </button>
          <button
            className={`sidebar-nav-item ${desktopTab === 'settings' ? 'active' : ''}`}
            onClick={() => { setDesktopTab('settings'); setIsNavOpen(false); }}
            title="Settings & Calibrations" aria-label="Settings & Calibrations"
          >
            <Settings size={20} />
          </button>
        </nav>

        {/* Content Pane */}
        <main className="desktop-content">
          {/* VIEW: OVERVIEW TAB */}
          {desktopTab === 'overview' && (
            <OverviewTab
              sensors={sensors}
              energy={energy}
              dosing={dosing}
              activeCrop={activeCrop}
              activeStage={activeStage}
              selectCrop={selectCrop}
              cropProfile={cropProfile}
              tasks={tasks}
              toggleTask={toggleTask}
              getCompletedTasksCount={getCompletedTasksCount}
              fetchData={fetchData}
              currentTime={currentTime}
              farmLocation={farmLocation}
              setDesktopTab={setDesktopTab}
              greenhouseSections={greenhouseSections}
              updateGreenhouseSection={updateGreenhouseSection}
              bayUpdateLogs={bayUpdateLogs}
              pumpingLogs={pumpingLogs}
              pumpTimestamps={pumpTimestamps}
              sensorLogs={sensorLogs}
              overviewMapImage={overviewMapImage}
              activeSectionId={activeSectionId}
              setActiveSectionId={setActiveSectionId}
              getSectionHealthColor={getSectionHealthColor}
              getSectionSensors={getSectionSensors}
            />
          )}


          {/* VIEW: GREENHOUSE MAP TAB */}
          {desktopTab === 'map' && (
            <MapTab
              activeSectionId={activeSectionId}
              setActiveSectionId={setActiveSectionId}
              activeSectionData={activeSectionData}
              activeSectionSensors={activeSectionSensors}
              getSectionHealthColor={getSectionHealthColor}
              greenhouseSections={greenhouseSections}
              updateGreenhouseSection={updateGreenhouseSection}
              setGreenhouseSections={setGreenhouseSections}
              bayUpdateLogs={bayUpdateLogs}
              phiExpectations={phiExpectations}
            />
          )}

          {/* VIEW: MONITOR TAB */}
          {desktopTab === 'monitor' && (
            <MonitorTab
              sensors={sensors}
              overrides={overrides}
              selectedCropTab={selectedCropTab}
              setSelectedCropTab={setSelectedCropTab}
              selectCrop={selectCrop}
              activeStage={activeStage}
              cropProfile={cropProfile}
              wateringMode={wateringMode}
              setWateringMode={setWateringMode}
              wateringDays={wateringDays}
              setWateringDays={setWateringDays}
              waterVolume={waterVolume}
              setWaterVolume={setWaterVolume}
              wateringSlots={wateringSlots}
              addWateringSlot={addWateringSlot}
              updateSlotField={updateSlotField}
              deleteWateringSlot={deleteWateringSlot}
              isWateringNow={isWateringNow}
              manualTimeLeft={manualTimeLeft}
              triggerManualWater={triggerManualWater}
              getNextWateringText={getNextWateringText}
              greenhouseSections={greenhouseSections}
            />
          )}

          {/* VIEW: GROWTH TAB */}
          {desktopTab === 'growth' && (
            <GrowthTab
              selectedCropTab={selectedCropTab}
              setSelectedCropTab={setSelectedCropTab}
              activeStage={activeStage}
              cropProfile={cropProfile}
              greenhouseSections={greenhouseSections}
              updateGreenhouseSection={updateGreenhouseSection}
              bayUpdateLogs={bayUpdateLogs}
              updateBayUpdateLog={updateBayUpdateLog}
              deleteBayUpdateLog={deleteBayUpdateLog}
              phiExpectations={phiExpectations}
              setPhiExpectations={setPhiExpectations}
            />
          )}

          {/* VIEW: SETTINGS TAB */}
          {desktopTab === 'settings' && (
            <SettingsTab
              ownerName={ownerName}
              setOwnerName={setOwnerName}
              ownerRole={ownerRole}
              setOwnerRole={setOwnerRole}
              isEditingOwner={isEditingOwner}
              setIsEditingOwner={setIsEditingOwner}
              ownerAvatar={ownerAvatar}
              setOwnerAvatar={setOwnerAvatar}
              ownerPhone={ownerPhone}
              setOwnerPhone={setOwnerPhone}
              ownerEmail={ownerEmail}
              setOwnerEmail={setOwnerEmail}
              farmLocation={farmLocation}
              setFarmLocation={setFarmLocation}
              dashboardTheme={dashboardTheme}
              setDashboardTheme={handleThemeChange}
              criticalAlerts={criticalAlerts}
              setCriticalAlerts={setCriticalAlerts}
              energySaver={energySaver}
              setEnergySaver={setEnergySaver}
              dosing={dosing}
              sensors={sensors}
              smsWebhookUrl={smsWebhookUrl}
              setSmsWebhookUrl={setSmsWebhookUrl}
              waterThresholdPct={waterThresholdPct}
              setWaterThresholdPct={setWaterThresholdPct}
              tankFullHeightCm={tankFullHeightCm}
              setTankFullHeightCm={setTankFullHeightCm}
              smsAlertLogs={smsAlertLogs}
              onSendTestSms={() => {
                const rawWater = Number(sensors?.waterLevel);
                const pct = Number.isFinite(rawWater)
                  ? (isFirebaseEnabled() ? Math.max(0, Math.min(100, (rawWater / Math.max(1, tankFullHeightCm)) * 100)) : rawWater)
                  : null;
                return dispatchSmsAlert({ reasons: ['low_water_level'], waterLevelPct: pct, isTest: true });
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
