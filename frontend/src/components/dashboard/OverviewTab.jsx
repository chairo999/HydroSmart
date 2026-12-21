import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Leaf, Thermometer, Sun, Droplet, Wind, Zap, Cpu, RefreshCw, Check, ChevronRight, Activity, Clock,
  ArrowUp, ArrowDown, X, FileText, CheckCircle2, Search, Calendar, ChevronLeft,
  Moon, AlertCircle, Info, Sparkles, Sprout, Compass, MapPin, Camera, Upload, Ruler
} from 'lucide-react';
import { CROP_IMAGES, CROP_SPECIES, CROP_DETAILS, GREENHOUSE_SECTIONS, SUPPORTED_CROPS, formatShortDate } from '../../shared/constants';
import { calculateBayPHI, DEFAULT_PHI_EXPECTATIONS } from '../../shared/phiUtils';
import { captureBayThumbnails, analyzePlantImage, RECOMMENDED_DISTANCE_CM } from '../../shared/plantVision';

export default function OverviewTab({
  sensors,
  energy,
  dosing,
  activeCrop,
  activeStage,
  selectCrop,
  cropProfile,
  fetchData,
  currentTime,
  farmLocation = 'Muntinlupa City, Philippines',
  setDesktopTab,
  greenhouseSections = GREENHOUSE_SECTIONS,
  updateGreenhouseSection,
  bayUpdateLogs = [],
  phiExpectations = DEFAULT_PHI_EXPECTATIONS,
  pumpingLogs = [],
  pumpTimestamps = {},
  sensorLogs = [],
  overviewMapImage,
  activeSectionId,
  setActiveSectionId,
  getSectionHealthColor,
  getSectionSensors
}) {
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [modalTab, setModalTab] = useState('pumping'); // 'pumping' | 'sensors'
  const [logFilter, setLogFilter] = useState('all');
  const [logSearch, setLogSearch] = useState('');

  // Always resolve the latest active map image from localStorage (updated immediately when MapTab changes) or synced Firebase prop
  const resolveLatestMapImage = () => {
    try {
      const savedHistory = localStorage.getItem('hydrosmart_map_history');
      const activeId = localStorage.getItem('hydrosmart_active_map_id');
      if (savedHistory) {
        const parsed = JSON.parse(savedHistory);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const match = (activeId && parsed.find(m => m.id === activeId)) || parsed[0];
          if (match?.image) return match.image;
        }
      }
      return localStorage.getItem('hydrosmart_map_bg_image') || overviewMapImage || '/images/hydro-bg.jpg';
    } catch (e) {
      return overviewMapImage || '/images/hydro-bg.jpg';
    }
  };

  const [currentMapImage, setCurrentMapImage] = useState(resolveLatestMapImage);

  useEffect(() => {
    setCurrentMapImage(resolveLatestMapImage());
  }, [overviewMapImage, greenhouseSections]);

  const [localSelectedBayId, setLocalSelectedBayId] = useState(() => activeSectionId || 1);
  const selectedBayId = activeSectionId ?? localSelectedBayId;
  const [isEditingSelectedBay, setIsEditingSelectedBay] = useState(false);
  const [bayEditError, setBayEditError] = useState('');
  const [selectedBayDraft, setSelectedBayDraft] = useState(null);
  const handleSelectBay = (id) => {
    setLocalSelectedBayId(id);
    if (setActiveSectionId) setActiveSectionId(id);
    setIsEditingSelectedBay(false);
    setSelectedBayDraft(null);
    setBayEditError('');
  };

  // Auto-captured per-bay screenshots from the Greenhouse Layout Map
  const [baySnapshots, setBaySnapshots] = useState({});
  useEffect(() => {
    let mounted = true;
    const list = greenhouseSections && greenhouseSections.length > 0 ? greenhouseSections : GREENHOUSE_SECTIONS;
    captureBayThumbnails(currentMapImage, list).then((snaps) => {
      if (mounted && snaps) setBaySnapshots(snaps);
    });
    return () => { mounted = false; };
  }, [currentMapImage, greenhouseSections]);

  // Simple Leaf Counter & Height Indicator Vision Model State
  const visionFileInputRef = useRef(null);
  const [visionDistanceCm, setVisionDistanceCm] = useState(RECOMMENDED_DISTANCE_CM);
  const [visionSourceImage, setVisionSourceImage] = useState('/images/sample-basil-test.jpg');
  const [visionSourceLabel, setVisionSourceLabel] = useState('Sample Basil Test Photo');
  const [visionAnchor, setVisionAnchor] = useState({ anchorXNorm: 0.5, anchorYNorm: 0.55 });
  const [visionAnalyzing, setVisionAnalyzing] = useState(false);
  const [visionResult, setVisionResult] = useState(null);
  const [visionError, setVisionError] = useState('');
  const [visionSavedMsg, setVisionSavedMsg] = useState('');

  const runPlantVisionAnalysis = async (
    src,
    label = visionSourceLabel,
    dist = visionDistanceCm,
    anchor = { anchorXNorm: 0.5, anchorYNorm: 0.55 }
  ) => {
    if (!src) return;
    setVisionAnalyzing(true);
    setVisionError('');
    setVisionSavedMsg('');
    setVisionSourceImage(src);
    setVisionSourceLabel(label);
    setVisionAnchor(anchor);
    try {
      const result = await analyzePlantImage(src, {
        distanceCm: dist,
        anchorXNorm: anchor.anchorXNorm,
        anchorYNorm: anchor.anchorYNorm
      });
      setVisionResult(result);
    } catch (err) {
      setVisionError(err?.message || 'Could not analyze plant photo');
    } finally {
      setVisionAnalyzing(false);
    }
  };

  // Auto-run once on the sample basil test image on mount so the model shows an immediate demo
  useEffect(() => {
    runPlantVisionAnalysis('/images/sample-basil-test.jpg', 'Sample Basil Test Photo', RECOMMENDED_DISTANCE_CM);
  }, []);


  // Muntinlupa City Weather State (Dynamic Day / Night & Forecast)
  const [weatherData, setWeatherData] = useState({
    temp: Math.round(sensors.airTemp || 28),
    high: 33,
    low: 24,
    condition: 'Partly Cloudy',
    humidity: sensors.humidity || 75,
    isDay: true,
    sunrise: '05:46 AM',
    sunset: '05:38 PM',
    lastUpdated: new Date()
  });

  // Harvest Calendar State
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(null);
  const [cropCalendarFilter, setCropCalendarFilter] = useState('all');

  // Precision TDS without rounding
  const currentTDS = sensors.tds !== undefined && sensors.tds !== null ? sensors.tds : +(sensors.ec * 500).toFixed(2);
  const minTDS = Math.round((cropProfile?.targets?.ec?.min || 1.2) * 500);
  const maxTDS = Math.round((cropProfile?.targets?.ec?.max || 1.8) * 500);
  const targetTDS = Math.round((cropProfile?.targets?.ec?.optimal || 1.5) * 500);
  const targetPH = cropProfile?.targets?.ph?.optimal || 6.0;

  // Track previous pH reading to compare with the new reading (base indicator on increase / decrease vs latest previous reading)
  const [previousPh, setPreviousPh] = useState(sensors.prevPh !== undefined ? Number(sensors.prevPh) : null);
  const lastPhRef = React.useRef(sensors.ph);

  useEffect(() => {
    if (sensors.prevPh !== undefined && sensors.prevPh !== null) {
      setPreviousPh(Number(sensors.prevPh));
    } else if (lastPhRef.current !== undefined && Number(lastPhRef.current) !== Number(sensors.ph)) {
      setPreviousPh(Number(lastPhRef.current));
      lastPhRef.current = sensors.ph;
    }
  }, [sensors.ph, sensors.prevPh]);

  const currentPhVal = Number(sensors.ph);
  const prevPhVal = previousPh !== null && !isNaN(previousPh) ? previousPh : null;
  const phDiff = prevPhVal !== null ? Number((currentPhVal - prevPhVal).toFixed(2)) : 0;
  const phIncreased = prevPhVal !== null && phDiff > 0;
  const phDecreased = prevPhVal !== null && phDiff < 0;
  const phStable = prevPhVal !== null && phDiff === 0;


  // Real-Time Muntinlupa City Weather with Day/Night Calculation
  useEffect(() => {
    let isMounted = true;
    const fetchWeather = async () => {
      try {
        const res = await fetch(
          'https://api.open-meteo.com/v1/forecast?latitude=14.4081&longitude=121.0415&current=temperature_2m,relative_humidity_2m,is_day,weather_code&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min&timezone=Asia%2FManila'
        );
        if (res.ok) {
          const json = await res.json();
          if (isMounted && json.current) {
            const current = json.current;
            const daily = json.daily || {};
            const isDayTime = current.is_day === 1;

            const formatTimeOnly = (isoStr) => {
              if (!isoStr) return '';
              const d = new Date(isoStr);
              return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Manila' });
            };

            const weatherCodeMap = {
              0: 'Clear Sky', 1: 'Mainly Clear', 2: 'Partly Cloudy', 3: 'Overcast',
              45: 'Foggy', 48: 'Depositing Rime Fog',
              51: 'Light Drizzle', 53: 'Moderate Drizzle', 55: 'Dense Drizzle',
              61: 'Slight Rain', 63: 'Moderate Rain', 65: 'Heavy Rain',
              80: 'Rain Showers', 95: 'Thunderstorm'
            };

            setWeatherData({
              temp: Math.round(current.temperature_2m),
              high: daily.temperature_2m_max?.[0] ? Math.round(daily.temperature_2m_max[0]) : 33,
              low: daily.temperature_2m_min?.[0] ? Math.round(daily.temperature_2m_min[0]) : 24,
              condition: weatherCodeMap[current.weather_code] || (isDayTime ? 'Sunny' : 'Clear Night'),
              humidity: current.relative_humidity_2m || sensors.humidity || 75,
              isDay: isDayTime,
              sunrise: formatTimeOnly(daily.sunrise?.[0]) || '05:46 AM',
              sunset: formatTimeOnly(daily.sunset?.[0]) || '05:38 PM',
              lastUpdated: new Date()
            });
          }
        }
      } catch (e) {
        // Fallback using Manila local clock
        const manilaHour = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' })).getHours();
        const isDayTime = manilaHour >= 6 && manilaHour < 18;
        if (isMounted) {
          setWeatherData(prev => ({
            ...prev,
            temp: Math.round(sensors.airTemp || 28),
            isDay: isDayTime
          }));
        }
      }
    };

    fetchWeather();
    const interval = setInterval(fetchWeather, 180000); // 3 mins refresh
    return () => { isMounted = false; clearInterval(interval); };
  }, [sensors.airTemp, sensors.humidity]);

  // Relative timestamp calculator
  const formatRelativeTime = (timeMs, now = new Date()) => {
    const elapsedSec = Math.max(0, Math.floor((now.getTime() - timeMs) / 1000));
    if (elapsedSec < 10) return 'Just now';
    if (elapsedSec < 60) return `${elapsedSec} seconds ago`;
    const elapsedMin = Math.floor(elapsedSec / 60);
    if (elapsedMin === 1) return '1 minute ago';
    if (elapsedMin < 60) return `${elapsedMin} minutes ago`;
    const elapsedHours = Math.floor(elapsedMin / 60);
    if (elapsedHours === 1) return '1 hour ago';
    if (elapsedHours < 24) return `${elapsedHours} hours ago`;
    const elapsedDays = Math.floor(elapsedHours / 24);
    if (elapsedDays === 1) return '1 day ago';
    return `${elapsedDays} days ago`;
  };

  const formatPumpDateTime = (log) => {
    if (!log) return '—';
    if (log.timestamp) {
      const d = new Date(log.timestamp);
      if (!isNaN(d.getTime())) {
        const datePart = log.date || d.toLocaleDateString('en-CA');
        const timePart = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
        return `${datePart} • ${timePart}`;
      }
    }
    if (log.date && log.startTime) return `${log.date} • ${log.startTime}`;
    return '—';
  };

  // Active Cultivated Crops from Greenhouse Configuration
  const sectionsList = greenhouseSections && greenhouseSections.length > 0 ? greenhouseSections : GREENHOUSE_SECTIONS;
  const uniqueCultivatedCrops = useMemo(() => {
    const set = new Set(sectionsList.map(s => s.cropKey));
    return Array.from(set);
  }, [sectionsList]);

  // Multi-Crop Harvest Calculations
  const cropSchedules = useMemo(() => {
    const now = currentTime || new Date();
    return sectionsList.map(bay => {
      const details = CROP_DETAILS[bay.cropKey] || {
        name: bay.cropKey.charAt(0).toUpperCase() + bay.cropKey.slice(1),
        maturityDays: 30,
        milestones: []
      };

      if (!bay.plantedDate) {
        return {
          ...bay,
          cropName: details.name,
          details,
          hasValidSchedule: false,
          statusMessage: 'Planted date not set — harvest date cannot yet be calculated'
        };
      }

      const planted = new Date(bay.plantedDate);
      if (isNaN(planted.getTime())) {
        return {
          ...bay,
          cropName: details.name,
          details,
          hasValidSchedule: false,
          statusMessage: 'Invalid planting date — harvest date cannot yet be calculated'
        };
      }

      const maturityDays = details.maturityDays || 30;
      const expectedHarvestDate = new Date(planted.getTime() + maturityDays * 86400000);
      const daysElapsed = Math.max(0, Math.floor((now.getTime() - planted.getTime()) / 86400000));
      const daysRemaining = Math.max(0, Math.ceil((expectedHarvestDate.getTime() - now.getTime()) / 86400000));
      const progressPct = Math.min(100, Math.max(0, Math.round((daysElapsed / maturityDays) * 100)));

      // Current Growth Milestone
      let currentMilestone = 'Early Seedling';
      if (details.milestones && details.milestones.length > 0) {
        for (const m of details.milestones) {
          if (daysElapsed >= m.day) {
            currentMilestone = m.label;
          }
        }
      }

      // Stage label
      let currentStage = bay.stage || (daysRemaining === 0 ? 'Harvest Ready' : progressPct > 35 ? 'Vegetative' : 'Seedling');

      return {
        ...bay,
        cropName: details.name,
        details,
        hasValidSchedule: true,
        plantedDateFormatted: planted.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }),
        expectedHarvestDateFormatted: expectedHarvestDate.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
        expectedHarvestDate,
        daysElapsed,
        daysRemaining,
        maturityDays,
        progressPct,
        currentMilestone,
        currentStage,
        isHarvestReady: daysRemaining === 0
      };
    });
  }, [sectionsList, currentTime]);

  // Find the soonest harvest
  const nextScheduledHarvest = useMemo(() => {
    const valid = cropSchedules.filter(c => c.hasValidSchedule && c.daysRemaining > 0);
    if (valid.length === 0) return null;
    return valid.sort((a, b) => a.daysRemaining - b.daysRemaining)[0];
  }, [cropSchedules]);

  // Use real pumping logs from Firebase/simulator. If none available yet, show a useful placeholder.
  const allSystemLogs = pumpingLogs.length > 0
    ? pumpingLogs
    : [
        {
          id: 'placeholder-1',
          timestamp: currentTime.getTime() - 60000,
          pump: 'System',
          pumpLabel: 'System',
          type: 'nutrient',
          direction: null,
          dosage: '—',
          action: 'Awaiting pump activity data…',
          details: 'No pump events recorded yet. Connect to Firebase or start the local server.'
        }
      ];

  const latestLog = allSystemLogs[0] || null;
  // Find the most recent pH pump event to determine arrow direction
  // This uses actual pump type (ph_up or ph_down) — NOT a guess from pH value comparison
  const latestPHLog = allSystemLogs.find(l => l.type === 'ph');
  const isExpectedIncrease = latestPHLog
    ? latestPHLog.direction === 'up'
    : (Number(sensors.ph) < targetPH); // fallback: only if no pump event exists


  // Manila Date Formatter
  const manilaDateString = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Manila'
  }).format(currentTime || new Date());

  // Harvest Calendar Month Navigation
  const monthYearLabel = calendarMonth.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });

  const nextMonth = () => {
    setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1));
  };
  const prevMonth = () => {
    setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1));
  };
  const resetToCurrentMonth = () => {
    setCalendarMonth(new Date());
    setSelectedCalendarDate(null);
  };

  // Generate calendar days for viewed month
  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Sun
    const totalDaysInMonth = new Date(year, month + 1, 0).getDate();

    const days = [];
    for (let i = 0; i < firstDayIndex; i++) {
      days.push({ dayNumber: null, isCurrentMonth: false });
    }
    for (let d = 1; d <= totalDaysInMonth; d++) {
      const dateObj = new Date(year, month, d);
      // Find harvests on this specific day
      const harvestsOnDay = cropSchedules.filter(c => {
        if (!c.hasValidSchedule) return false;
        const h = c.expectedHarvestDate;
        return h.getFullYear() === year && h.getMonth() === month && h.getDate() === d;
      });

      days.push({
        dayNumber: d,
        dateObj,
        isCurrentMonth: true,
        harvests: harvestsOnDay,
        isToday: dateObj.toDateString() === (currentTime || new Date()).toDateString()
      });
    }
    return days;
  }, [calendarMonth, cropSchedules, currentTime]);

  return (
    <>
      <div className="dashboard-redesign-grid fade-in">
        {/* LEFT COLUMN */}
        <div className="dashboard-redesign-col">
          {/* Notification Banner (Reflects Multi-Crop System) */}
          <div className="dashboard-notification-banner">
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div className="notif-banner-badge-container">
                <span className="notif-banner-days">
                  {nextScheduledHarvest ? nextScheduledHarvest.daysRemaining : 14}
                </span>
                <span className="notif-banner-days-lbl">Days</span>
              </div>
              <div className="notif-banner-divider" />
              <span className="notif-banner-text">
                NFT circulation active for <b>{uniqueCultivatedCrops.length} cultivated crops</b> ({uniqueCultivatedCrops.map(c => c.charAt(0).toUpperCase() + c.slice(1)).join(', ')}). {nextScheduledHarvest ? `Earliest harvest: ${nextScheduledHarvest.cropName} in ${nextScheduledHarvest.daysRemaining} days.` : 'Harvest tracking enabled.'}
              </span>
            </div>
            <div className="notif-banner-icon-bg">
              <Leaf size={16} style={{ color: '#5b8e3b' }} />
            </div>
          </div>

          {/* Greenhouse Layout Map + Clickable Tiled Bays (Replaces Hero Banner) */}
          {(() => {
            const selectedBay = sectionsList.find(s => s.id === selectedBayId) || sectionsList[0];
            const resolveHealthColor = (health) => {
              if (getSectionHealthColor) return getSectionHealthColor(health);
              if (health >= 90) return 'good';
              if (health >= 70) return 'warning';
              return 'critical';
            };
            const resolveBaySensors = (bayId) => {
              if (getSectionSensors) return getSectionSensors(bayId);
              const seed = bayId * 1.5;
              const ecVal = +(sensors.ec + (Math.cos(seed) * 0.1)).toFixed(2);
              return {
                ph: +(sensors.ph + (Math.sin(seed) * 0.15)).toFixed(1),
                ec: ecVal,
                tds: Math.round(ecVal * 500),
                humidity: Math.round(sensors.humidity + (Math.cos(seed) * 4)),
                waterLevel: Math.round(sensors.waterLevel + (Math.sin(seed * 2) * 3)),
                temperature: +(sensors.waterTemp + (Math.cos(seed * 1.5) * 1.2)).toFixed(1)
              };
            };
            const selectedBayHealth = selectedBay
              ? (selectedBay.health ?? (selectedBay.id === 4 ? 41 : (selectedBay.id === 2 || selectedBay.id === 7 ? 75 : selectedBay.baseHealth)))
              : 90;
            const selectedBayColor = resolveHealthColor(selectedBayHealth);
            const selectedBaySensors = selectedBay ? resolveBaySensors(selectedBay.id) : null;

            return (
              <div className="panel-card overview-map-card">
                {/* Card Header */}
                <div className="overview-map-header">
                  <div className="drawer-title-group">
                    <div className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: '7px', justifyContent: 'flex-start' }}>
                      <Compass size={16} style={{ color: 'var(--primary)' }} />
                      <span>Greenhouse Layout Map</span>
                    </div>
                    <span className="panel-card-subtitle" style={{ marginTop: '2px' }}>
                      Click any bay pin on the map or tile below to inspect its live details
                    </span>
                  </div>
                  <button
                    type="button"
                    className="overview-open-map-btn"
                    onClick={() => setDesktopTab('map')}
                  >
                    Manage Map <ChevronRight size={14} />
                  </button>
                </div>

                {/* Live Map Image with Clickable Bay Pins */}
                <div className="overview-map-canvas">
                  <img
                    src={currentMapImage}
                    className="map-bg-image"
                    alt="Greenhouse Layout Map"
                    onError={(e) => { e.target.src = '/images/hydro-bg.jpg'; }}
                  />
                  {sectionsList.map(s => {
                    const computedHealth = s.health ?? (s.id === 4 ? 41 : (s.id === 2 || s.id === 7 ? 75 : s.baseHealth));
                    const healthColor = resolveHealthColor(computedHealth);
                    const isSelected = selectedBay?.id === s.id;
                    return (
                      <div
                        key={s.id}
                        className={`map-hotspot ${isSelected ? 'active' : ''} health-${healthColor}`}
                        style={{
                          left: `${s.x || 50}%`,
                          top: `${s.y || 50}%`,
                          transform: isSelected ? 'scale(1.2)' : 'scale(1)'
                        }}
                        onClick={() => handleSelectBay(s.id)}
                        title={`${s.name} • ${s.cropKey} (${computedHealth}%)`}
                      >
                        {s.id}
                        {isSelected && (
                          <span className="map-hotspot-label">
                            {s.name}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Tiled Bays Grid */}
                <div className="overview-bay-tiles-section">
                  <div className="overview-bay-tiles-heading">
                    <span>Greenhouse Bays ({sectionsList.length})</span>
                    <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>
                      Tap a tile to view details
                    </span>
                  </div>
                  <div className="overview-bay-tiles-grid">
                    {sectionsList.map(s => {
                      const computedHealth = s.health ?? (s.id === 4 ? 41 : (s.id === 2 || s.id === 7 ? 75 : s.baseHealth));
                      const healthColor = resolveHealthColor(computedHealth);
                      const isSelected = selectedBay?.id === s.id;
                      const cropLabel = s.cropKey ? s.cropKey.charAt(0).toUpperCase() + s.cropKey.slice(1) : 'Crop';
                      return (
                        <button
                          key={s.id}
                          type="button"
                          className={`overview-bay-tile ${isSelected ? 'active' : ''}`}
                          onClick={() => handleSelectBay(s.id)}
                        >
                          <div className="overview-bay-tile-top">
                            <span className="overview-bay-tile-name">{s.name}</span>
                            <span className={`section-health-badge ${healthColor}`}>{computedHealth}%</span>
                          </div>
                          <div className="overview-bay-tile-bottom">
                            <span className="overview-bay-tile-crop">{cropLabel}</span>
                            <span className="overview-bay-tile-stage">{s.stage || 'Vegetative'}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Bay Details Panel */}
                {selectedBay && selectedBaySensors && (
                  <div className="overview-bay-detail-card">
                    <div className="overview-bay-detail-header">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <MapPin size={14} style={{ color: 'var(--primary)' }} />
                          <span style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-main)' }}>
                            {selectedBay.name}
                          </span>
                          <span className={`section-health-badge ${selectedBayColor}`}>
                            {selectedBayHealth}% Health
                          </span>
                          <span className="overall-health-badge" style={{ fontSize: '10px' }}>
                            {selectedBay.stage || 'Vegetative'} Stage
                          </span>
                        </div>
                        <span style={{ fontSize: '12px', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                          {selectedBay.cropKey ? selectedBay.cropKey.charAt(0).toUpperCase() + selectedBay.cropKey.slice(1) : ''} ({CROP_SPECIES[selectedBay.cropKey] || selectedBay.cropKey})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingSelectedBay) {
                            setIsEditingSelectedBay(false);
                            setSelectedBayDraft(null);
                          } else {
                            setSelectedBayDraft({
                              name: selectedBay.name || '',
                              cropKey: selectedBay.cropKey || 'lettuce',
                              stage: selectedBay.stage || 'Seedling',
                              plantHeight: selectedBay.plantHeight ?? '',
                              leafCount: selectedBay.leafCount ?? '',
                              plantedDate: selectedBay.plantedDate || '',
                              baseHealth: selectedBayHealth
                            });
                            setIsEditingSelectedBay(true);
                          }
                        }}
                        style={{
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-panel)',
                          color: 'var(--primary)',
                          borderRadius: '8px',
                          padding: '5px 10px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        {isEditingSelectedBay ? 'Cancel' : 'Edit Bay'}
                      </button>
                      <button
                        type='button'
                        onClick={() => { setModalTab('updates'); setShowLogsModal(true); }}
                        style={{
                          border: '1px solid var(--border-color)',
                          background: 'var(--bg-panel)',
                          color: 'var(--text-main)',
                          borderRadius: '8px',
                          padding: '7px 12px',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                      >
                        <FileText size={13} />
                        Update Logs ({bayUpdateLogs.length})
                      </button>
                    </div>

                    {isEditingSelectedBay && selectedBayDraft ? (
                      <form
                        className="overview-bay-detail-content"
                        style={{ display: 'block', paddingTop: '16px' }}
                        onSubmit={(event) => {
                          event.preventDefault();
                          const heightChanged = Number(selectedBayDraft.plantHeight) !== Number(selectedBay.plantHeight);
                          const leavesChanged = Number(selectedBayDraft.leafCount) !== Number(selectedBay.leafCount);
                          if (!heightChanged || !leavesChanged) {
                            setBayEditError('Both Plant Height and Number of Leaves must be updated together before saving.');
                            return;
                          }
                          setBayEditError('');
                          updateGreenhouseSection?.(selectedBay.id, {
                            ...selectedBayDraft,
                            baseHealth: Number(selectedBayDraft.baseHealth),
                            health: Number(selectedBayDraft.baseHealth),
                            lastRecordedAt: new Date().toISOString()
                          });
                          setIsEditingSelectedBay(false);
                          setSelectedBayDraft(null);
                        }}
                      >
                        <div className="overview-bay-detail-grid">
{(() => {
  const phiData = calculateBayPHI(selectedBay, bayUpdateLogs, phiExpectations);
  return (
    <div style={{ gridColumn: '1 / -1', padding: '14px 16px', borderRadius: '12px', border: '1px solid ' + phiData.classification.border, background: phiData.classification.bg, display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Automatic Plant Health Index (PHI)</span>
          <span style={{ padding: '3px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: 700, color: phiData.classification.color, background: 'var(--bg-card)', border: '1px solid ' + phiData.classification.border }}>
            {phiData.classification.label}
          </span>
        </div>
        <span style={{ fontSize: '20px', fontWeight: 800, color: phiData.classification.color }}>
          {phiData.phi !== null ? (phiData.phi + '%') : '—'}
        </span>
      </div>
      <div style={{ width: '100%', height: '7px', borderRadius: '999px', background: 'rgba(0,0,0,0.08)', overflow: 'hidden' }}>
        <div style={{ width: (phiData.phi ?? 0) + '%', height: '100%', borderRadius: '999px', background: phiData.classification.color, transition: 'width 0.3s ease' }} />
      </div>
      {phiData.phi !== null ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '11px', color: 'var(--text-secondary)' }}>
          <span>Height Score (50%): <strong>{phiData.heightScore}%</strong> (+{phiData.actualHeightGrowth} cm)</span>
          <span>Leaf Score (50%): <strong>{phiData.leafScore}%</strong> (+{phiData.actualLeafGrowth} leaves)</span>
          {phiData.previous && (
            <span>Prev: <strong>{phiData.previous.plantHeight} cm / {phiData.previous.leafCount} leaves</strong> → Curr: <strong>{phiData.current.plantHeight} cm / {phiData.current.leafCount} leaves</strong></span>
          )}
        </div>
      ) : (
        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          Record at least 2 measurements for this bay to calculate its Plant Health Index.
        </div>
      )}
      {phiData.needsInspection && (
        <div style={{ fontSize: '11px', fontWeight: 700, color: '#ef4444' }}>⚠ {phiData.inspectionReason}</div>
      )}
    </div>
  );
})()}
                          {[
                            ['Bay Name', 'name', 'text'],
                            ['Plant Height (cm)', 'plantHeight', 'number'],
                            ['Number of Leaves', 'leafCount', 'number'],
                            ['Health (%)', 'baseHealth', 'number']
                          ].map(([label, field, type]) => (
                            <label className="overview-bay-detail-item" key={field}>
                              <span className="overview-bay-detail-label">{label}</span>
                              <input
                                type={type}
                                min={type === 'number' ? 0 : undefined}
                                step={field === 'plantHeight' ? 'any' : (type === 'number' ? 1 : undefined)}
                                value={selectedBayDraft[field]}
                                onChange={(event) => setSelectedBayDraft(current => ({ ...current, [field]: event.target.value }))}
                                style={{ width: '100%', marginTop: '6px', padding: '8px', border: '1px solid var(--border-color)', borderRadius: '7px', background: 'var(--bg-panel)', color: 'var(--text-main)' }}
                              />
                            </label>
                          ))}
                          <label className="overview-bay-detail-item">
                            <span className="overview-bay-detail-label">Crop</span>
                            <select value={selectedBayDraft.cropKey} onChange={(event) => setSelectedBayDraft(current => ({ ...current, cropKey: event.target.value }))} style={{ width: '100%', marginTop: '6px', padding: '8px', border: '1px solid var(--border-color)', borderRadius: '7px', background: 'var(--bg-panel)', color: 'var(--text-main)' }}>
                              {SUPPORTED_CROPS.map(crop => <option key={crop} value={crop}>{crop.charAt(0).toUpperCase() + crop.slice(1)}</option>)}
                            </select>
                          </label>
                          <label className="overview-bay-detail-item">
                            <span className="overview-bay-detail-label">Stage</span>
                            <select value={selectedBayDraft.stage} onChange={(event) => setSelectedBayDraft(current => ({ ...current, stage: event.target.value }))} style={{ width: '100%', marginTop: '6px', padding: '8px', border: '1px solid var(--border-color)', borderRadius: '7px', background: 'var(--bg-panel)', color: 'var(--text-main)' }}>
                              {['Seedling', 'Vegetative', 'Flowering', 'Harvest Ready'].map(stage => <option key={stage} value={stage}>{stage}</option>)}
                            </select>
                          </label>
                          <label className="overview-bay-detail-item">
                            <span className="overview-bay-detail-label">Planted Date</span>
                            <input type="date" value={selectedBayDraft.plantedDate} onChange={(event) => setSelectedBayDraft(current => ({ ...current, plantedDate: event.target.value }))} style={{ width: '100%', marginTop: '6px', padding: '8px', border: '1px solid var(--border-color)', borderRadius: '7px', background: 'var(--bg-panel)', color: 'var(--text-main)' }} />
                          </label>
                        </div>
                        {bayEditError && (
                          <div style={{ marginTop: '12px', padding: '8px 12px', borderRadius: '8px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#ef4444', fontSize: '12px', fontWeight: 600 }}>
                            {bayEditError}
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '14px' }}>
                          <button type="submit" style={{ border: 0, background: 'var(--primary)', color: '#fff', borderRadius: '8px', padding: '8px 14px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>Save Changes</button>
                        </div>
                      </form>
                    ) : <div className="overview-bay-detail-content">
                      <div className="overview-bay-snapshot-box">
                        {baySnapshots[selectedBay.id]?.displayUrl ? (
                          <img
                            src={baySnapshots[selectedBay.id].displayUrl}
                            alt={`Auto screenshot of ${selectedBay.name}`}
                            className="overview-bay-snapshot-img"
                          />
                        ) : (
                          <div className="overview-bay-snapshot-empty">
                            <Camera size={18} />
                            <span>Capturing map crop…</span>
                          </div>
                        )}
                        <div className="overview-bay-snapshot-footer">
                          <span>Auto-captured from Map ({selectedBay.x || 50}%, {selectedBay.y || 50}%)</span>
                          {baySnapshots[selectedBay.id]?.cleanUrl && (
                            <button
                              type="button"
                              className="overview-snapshot-analyze-btn"
                              onClick={() => {
                                const snap = baySnapshots[selectedBay.id];
                                runPlantVisionAnalysis(
                                  snap.cleanUrl,
                                  `${selectedBay.name} Snapshot`,
                                  visionDistanceCm,
                                  { anchorXNorm: snap.pinXNorm, anchorYNorm: snap.pinYNorm }
                                );
                              }}
                            >
                              Analyze Crop
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="overview-bay-detail-grid">
                        <div className="overview-bay-detail-item">
                          <span className="overview-bay-detail-label">Plant Height</span>
                          <span className="overview-bay-detail-val">
                            {selectedBay.plantHeight !== undefined && selectedBay.plantHeight !== ''
                              ? `${selectedBay.plantHeight} cm`
                              : 'Not measured'}
                          </span>
                        </div>
                        <div className="overview-bay-detail-item">
                          <span className="overview-bay-detail-label">Number of Leaves</span>
                          <span className="overview-bay-detail-val">
                            {selectedBay.leafCount !== undefined && selectedBay.leafCount !== ''
                              ? `${selectedBay.leafCount} leaves`
                              : 'Not counted'}
                          </span>
                        </div>
                        <div className="overview-bay-detail-item">
                          <span className="overview-bay-detail-label">Planted Date</span>
                          <span className="overview-bay-detail-val">{selectedBay.plantedDate || 'Not set'}</span>
                        </div>
                        <div className="overview-bay-detail-item">
                          <span className="overview-bay-detail-label">Last Recorded</span>
                          <span className="overview-bay-detail-val">
                            {selectedBay.lastRecordedAt
                              ? new Date(selectedBay.lastRecordedAt).toLocaleString('en-PH', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                  timeZone: 'Asia/Manila'
                                })
                              : 'Not recorded yet'}
                          </span>
                        </div>
                        <div className="overview-bay-detail-item">
                          <span className="overview-bay-detail-label">Est. pH / TDS</span>
                          <span className="overview-bay-detail-val">{selectedBaySensors.ph} • {selectedBaySensors.tds} ppm</span>
                        </div>
                        <div className="overview-bay-detail-item">
                          <span className="overview-bay-detail-label">Est. Temp / Level</span>
                          <span className="overview-bay-detail-val">{selectedBaySensors.temperature}°C • {selectedBaySensors.waterLevel} cm</span>
                        </div>
                      </div>
                    </div>}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Plant Vision Model: Leaf Counter & Height Indicator */}
          <div className="panel-card overview-vision-card">
            <input
              ref={visionFileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (ev) => {
                  const dataUrl = ev.target?.result;
                  if (dataUrl) runPlantVisionAnalysis(dataUrl, file.name, visionDistanceCm);
                };
                reader.readAsDataURL(file);
                e.target.value = '';
              }}
            />

            <div className="overview-map-header">
              <div className="drawer-title-group">
                <div className="panel-card-title" style={{ display: 'flex', alignItems: 'center', gap: '7px', justifyContent: 'flex-start' }}>
                  <Sparkles size={16} style={{ color: 'var(--primary)' }} />
                  <span>Leaf Counter &amp; Height Indicator (Vision Model)</span>
                </div>
                <span className="panel-card-subtitle" style={{ marginTop: '2px' }}>
                  Estimates leaf count and plant canopy height from a fixed-distance plant photo
                </span>
              </div>
              <span className="overall-health-badge" style={{ fontSize: '10px' }}>
                Calibrated @ {visionDistanceCm} cm
              </span>
            </div>

            {/* Fixed Camera Distance Guidance */}
            <div className="overview-vision-guide">
              <Ruler size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
              <span>
                <b>Recommended Photo Distance: {RECOMMENDED_DISTANCE_CM} cm (≈ 1.5 ft)</b> straight-on from the plant, keeping the white net cup and NFT pipe near the bottom of the frame for accurate height scaling.
              </span>
            </div>

            {/* Action Toolbar */}
            <div className="overview-vision-toolbar">
              <button
                type="button"
                className="overview-vision-btn primary"
                onClick={() => visionFileInputRef.current?.click()}
              >
                <Upload size={13} /> Upload Plant Photo
              </button>
              <button
                type="button"
                className="overview-vision-btn"
                onClick={() => runPlantVisionAnalysis('/images/sample-basil-test.jpg', 'Sample Basil Test Photo', visionDistanceCm)}
              >
                <Camera size={13} /> Load Sample Test Photo
              </button>
              {baySnapshots[selectedBayId]?.cleanUrl && (
                <button
                  type="button"
                  className="overview-vision-btn"
                  onClick={() => {
                    const activeBay = sectionsList.find(s => s.id === selectedBayId);
                    const snap = baySnapshots[selectedBayId];
                    runPlantVisionAnalysis(
                      snap.cleanUrl,
                      `${activeBay?.name || 'Bay'} Snapshot`,
                      visionDistanceCm,
                      { anchorXNorm: snap.pinXNorm, anchorYNorm: snap.pinYNorm }
                    );
                  }}
                >
                  <MapPin size={13} /> Analyze Selected Bay
                </button>
              )}
              {visionResult && updateGreenhouseSection && selectedBayId && (
                <button
                  type="button"
                  className="overview-vision-btn"
                  style={{ borderColor: 'var(--primary)', color: 'var(--primary)' }}
                  onClick={() => {
                    updateGreenhouseSection(selectedBayId, {
                      plantHeight: visionResult.heightCm,
                      leafCount: visionResult.leafCount
                    });
                    const activeBay = sectionsList.find(s => s.id === selectedBayId);
                    setVisionSavedMsg(`Saved to ${activeBay?.name || 'Bay'}`);
                  }}
                >
                  <Check size={13} /> Save to Bay
                </button>
              )}
              <label className="overview-vision-distance-input">
                <span>Distance (cm):</span>
                <input
                  type="number"
                  min="15"
                  max="150"
                  value={visionDistanceCm}
                  onChange={(e) => {
                    const nextDist = Math.max(15, Math.min(150, Number(e.target.value) || RECOMMENDED_DISTANCE_CM));
                    setVisionDistanceCm(nextDist);
                    if (visionSourceImage) {
                      runPlantVisionAnalysis(visionSourceImage, visionSourceLabel, nextDist, visionAnchor);
                    }
                  }}
                />
              </label>
            </div>

            {visionSavedMsg && (
              <div style={{ fontSize: '12px', color: 'var(--primary)', fontWeight: 700 }}>
                ✓ {visionSavedMsg}
              </div>
            )}

            {visionError && (
              <div style={{ fontSize: '12px', color: 'var(--red)', fontWeight: 600 }}>
                {visionError}
              </div>
            )}

            {/* Preview + Leaf & Height Metrics */}
            <div className="overview-vision-body">
              <div className="overview-vision-preview">
                {visionResult?.annotatedImageUrl || visionSourceImage ? (
                  <img
                    src={visionResult?.annotatedImageUrl || visionSourceImage}
                    alt={visionSourceLabel}
                    className="overview-vision-img"
                  />
                ) : (
                  <div className="overview-bay-snapshot-empty">No photo loaded</div>
                )}
                <span className="overview-vision-caption">
                  {visionAnalyzing ? 'Analyzing foliage…' : visionSourceLabel}
                </span>
              </div>

              <div className="overview-vision-stats">
                <div className="overview-vision-stat-card highlight">
                  <span className="overview-bay-detail-label">Estimated Leaf Count</span>
                  <span className="overview-vision-stat-val">
                    {visionResult ? visionResult.leafCount : '—'}
                    <span className="overview-vision-stat-unit"> leaves</span>
                  </span>
                  <span className="overview-vision-stat-sub">Foliage cluster segmentation</span>
                </div>

                <div className="overview-vision-stat-card">
                  <span className="overview-bay-detail-label">Plant Height</span>
                  <span className="overview-vision-stat-val" style={{ color: 'var(--amber)' }}>
                    {visionResult ? visionResult.heightCm : '—'}
                    <span className="overview-vision-stat-unit"> cm</span>
                  </span>
                  <span className="overview-vision-stat-sub">
                    {visionResult?.calibrationSource || `Scaled at ${visionDistanceCm} cm distance`}
                  </span>
                </div>

                <div className="overview-vision-stat-card">
                  <span className="overview-bay-detail-label">Canopy Width</span>
                  <span className="overview-vision-stat-val" style={{ color: 'var(--blue)' }}>
                    {visionResult ? visionResult.canopyWidthCm : '—'}
                    <span className="overview-vision-stat-unit"> cm</span>
                  </span>
                  <span className="overview-vision-stat-sub">Horizontal leaf spread</span>
                </div>

                <div className="overview-vision-stat-card">
                  <span className="overview-bay-detail-label">Model Confidence</span>
                  <span className="overview-vision-stat-val" style={{ color: 'var(--primary)' }}>
                    {visionResult ? `${visionResult.confidence}%` : '—'}
                  </span>
                  <span className="overview-vision-stat-sub">Excludes background mesh</span>
                </div>
              </div>
            </div>
          </div>

          {/* Suggested Crops Row (Now includes Basil) */}
          <div className="recommendation-section">
            <div className="recommendation-section-title-row">
              <h3 className="recommendation-section-title">
                Suggested Crops
              </h3>
              <a href="#see-all" className="recommendation-see-all" onClick={(e) => { e.preventDefault(); setDesktopTab('map'); }}>
                manage bays
              </a>
            </div>

            <div className="recommendations-grid">
              {['lettuce', 'pechay', 'spinach', 'basil'].map(crop => (
                <div
                  key={crop}
                  className={`recommendation-item-card ${activeCrop === crop ? 'active' : ''}`}
                  onClick={() => selectCrop(crop)}
                  title={`View profile for ${crop}`}
                >
                  <img src={CROP_IMAGES[crop]} className="recommendation-item-img" alt={crop} />
                  <div className="recommendation-item-info">
                    <span className="recommendation-item-name" style={{ textTransform: 'capitalize' }}>{crop}</span>
                    <span className="recommendation-item-species">({CROP_SPECIES[crop]})</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 6-parameters grid */}
          <div className="parameters-grid" style={{ alignSelf: 'stretch' }}>
            <div className="param-card health-premium">
              <div className="param-header-row">
                <span className="param-label">Plant Health</span>
                <div className="param-icon"><Leaf size={14} /></div>
              </div>
              <span className="param-value">94%</span>
              <span className="param-info">Crops showing robust root structure and stable absorption</span>
            </div>

            <div className="param-card">
              <div className="param-header-row">
                <span className="param-label">TDS Nutrients</span>
                <div className="param-icon"><Activity size={14} /></div>
              </div>
              <span className="param-value">{currentTDS} <span style={{ fontSize: '12px', fontWeight: 500 }}>ppm</span></span>
              <span className="param-info">Optimal TDS range: {minTDS}–{maxTDS} ppm (mg/L)</span>
            </div>

            <div className="param-card">
              <div className="param-header-row">
                <span className="param-label">Water Temp</span>
                <div className="param-icon"><Thermometer size={14} /></div>
              </div>
              <span className="param-value">{sensors.waterTemp}°C</span>
              <span className="param-info">DS18B20 Submersible Thermal Probe</span>
            </div>

            <div className="param-card">
              <div className="param-header-row">
                <span className="param-label">pH Level</span>
                <div className="param-icon"><Droplet size={14} /></div>
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                <span className="param-value">{sensors.ph}</span>
                {prevPhVal !== null ? (
                  phIncreased ? (
                    <span style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      color: '#10b981',
                      background: 'rgba(16, 185, 129, 0.12)',
                      padding: '2px 7px',
                      borderRadius: '6px'
                    }}>
                      <ArrowUp size={12} />
                      Increased (+{phDiff.toFixed(2)})
                    </span>
                  ) : phDecreased ? (
                    <span style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      color: '#ef4444',
                      background: 'rgba(239, 68, 68, 0.12)',
                      padding: '2px 7px',
                      borderRadius: '6px'
                    }}>
                      <ArrowDown size={12} />
                      Decreased ({phDiff.toFixed(2)})
                    </span>
                  ) : (
                    <span style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      color: '#6366f1',
                      background: 'rgba(99, 102, 241, 0.12)',
                      padding: '2px 7px',
                      borderRadius: '6px'
                    }}>
                      Stable (0.00)
                    </span>
                  )
                ) : (
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    color: 'var(--text-tertiary)',
                    background: 'var(--bg-card-hover)',
                    padding: '2px 7px',
                    borderRadius: '6px'
                  }}>
                    Calibrating
                  </span>
                )}
              </div>
              <span className="param-info" style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                <span>Analog pH Sensor probe readings</span>
                {prevPhVal !== null ? (
                  <span style={{
                    fontWeight: 700,
                    color: phIncreased ? '#10b981' : phDecreased ? '#ef4444' : '#6366f1',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '2px'
                  }}>
                    • {phIncreased ? `▲ +${phDiff.toFixed(2)} from prev (${prevPhVal})` : phDecreased ? `▼ ${phDiff.toFixed(2)} from prev (${prevPhVal})` : `• Stable vs prev (${prevPhVal})`}
                  </span>
                ) : (
                  <span style={{ color: 'var(--text-tertiary)' }}>• Baseline established</span>
                )}
              </span>
            </div>

            <div className="param-card">
              <div className="param-header-row">
                <span className="param-label">Air Temp / Humid</span>
                <div className="param-icon"><Wind size={14} /></div>
              </div>
              <span className="param-value" style={{ fontSize: '20px', marginTop: '4px' }}>
                {sensors.airTemp}°C / {sensors.humidity}%
              </span>
              <span className="param-info" style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                <span>DHT22 Ambient Sensor</span>
              </span>
            </div>

            <div className="param-card">
              <div className="param-header-row">
                <span className="param-label">Water Level</span>
                <div className="param-icon"><Droplet size={14} /></div>
              </div>
              <span className="param-value">
                {sensors.waterLevel} <span style={{ fontSize: '13px', fontWeight: 600 }}>cm</span>
              </span>
              <span className="param-info">Ultrasonic Reservoir Tank Depth Sensor</span>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div className="dashboard-redesign-col">
          {/* Weather Widget (Muntinlupa City with Dynamic Day / Night) */}
          <div className="panel-card weather-widget" style={{ padding: '20px' }}>
            <div className="weather-header" style={{ alignItems: 'flex-start' }}>
              <div className="drawer-title-group">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="weather-location" style={{ fontSize: '15px' }}>{farmLocation}</span>
                </div>
                <span className="weather-date" style={{ color: 'var(--text-tertiary)' }}>{manilaDateString}</span>
              </div>

              {/* Dynamic Day / Night Badge */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                borderRadius: '20px',
                fontSize: '11px',
                fontWeight: 800,
                letterSpacing: '0.4px',
                background: weatherData.isDay ? 'rgba(245, 158, 11, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                color: weatherData.isDay ? '#d97706' : '#6366f1',
                border: `1px solid ${weatherData.isDay ? 'rgba(245, 158, 11, 0.3)' : 'rgba(99, 102, 241, 0.3)'}`
              }}>
                {weatherData.isDay ? <Sun size={13} /> : <Moon size={13} />}
                <span>{weatherData.isDay ? 'DAY' : 'NIGHT'}</span>
              </div>
            </div>

            <div className="weather-main" style={{ marginTop: '14px', alignItems: 'center' }}>
              <div className="weather-temp-container">
                <span className="weather-temp">{weatherData.temp}</span>
                <span className="weather-temp-unit">°C</span>
              </div>
              <div className="weather-icon-desc">
                <div className="weather-desc" style={{ fontWeight: 700 }}>{weatherData.condition}</div>
                <div className="weather-minmax">
                  High: {weatherData.high}°C &nbsp;•&nbsp; Low: {weatherData.low}°C
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                  {weatherData.isDay ? `🌅 Sunrise: ${weatherData.sunrise} • Sunset: ${weatherData.sunset}` : `🌙 Night Cycle • Sunrise: ${weatherData.sunrise}`}
                </div>
              </div>
            </div>

            {/* Multi-Crop Cultivation Summary (Replaced single crop banner) */}
            <div style={{
              background: 'var(--bg-card-hover)',
              border: '1px solid var(--border-color)',
              borderRadius: '12px',
              padding: '12px 14px',
              marginTop: '14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              width: '100%',
              boxSizing: 'border-box'
            }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
                <span style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  lineHeight: 1.2,
                  color: 'var(--text-tertiary)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  textAlign: 'left'
                }}>
                  Multi-Crop Cultivation
                </span>
                <span style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: 'var(--text-main)',
                  marginTop: '4px',
                  lineHeight: 1.3,
                  textAlign: 'left'
                }}>
                  {uniqueCultivatedCrops.length} Active Varieties across {sectionsList.length} Bays
                </span>
              </div>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {uniqueCultivatedCrops.map(crop => (
                  <span
                    key={crop}
                    style={{
                      fontSize: '10px',
                      lineHeight: 1.2,
                      background: 'var(--bg-panel)',
                      border: '1px solid var(--border-color)',
                      padding: '4px 7px',
                      borderRadius: '999px',
                      fontWeight: 700,
                      color: 'var(--text-secondary)',
                      whiteSpace: 'nowrap'
                    }}
                    title={crop}
                  >
                    {crop.charAt(0).toUpperCase() + crop.slice(1)}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* MLP Dosing Control */}
          <div className="panel-card">
            <div className="panel-card-title">
              <span>MLP Dosing Control</span>
              <span style={{ fontSize: '11px', color: 'var(--blue)', fontWeight: 600 }}>v2.1-NEURAL</span>
            </div>
            <span className="panel-card-subtitle">Neural network peristaltic pump controller & dosing history</span>

            {/* 4 Peristaltic Pump Tiles — timestamps come from real per-pump activation records */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '4px' }}>
              <div style={{ background: 'var(--bg-card-hover)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)' }}>NUTRIENT A</span>
                  <span style={{ fontSize: '9px', color: 'var(--primary)', fontWeight: 600 }}>
                    {pumpTimestamps.nutrientA ? formatRelativeTime(new Date(pumpTimestamps.nutrientA).getTime(), currentTime) : '—'}
                  </span>
                </div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--primary)', marginTop: '2px' }}>
                  {dosing.nutrientA_ml} <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)' }}>mL</span>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  TDS: {currentTDS} ppm
                </div>
              </div>

              <div style={{ background: 'var(--bg-card-hover)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)' }}>NUTRIENT B</span>
                  <span style={{ fontSize: '9px', color: 'var(--blue)', fontWeight: 600 }}>
                    {pumpTimestamps.nutrientB ? formatRelativeTime(new Date(pumpTimestamps.nutrientB).getTime(), currentTime) : '—'}
                  </span>
                </div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--blue)', marginTop: '2px' }}>
                  {dosing.nutrientB_ml} <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)' }}>mL</span>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  TDS: {currentTDS} ppm
                </div>
              </div>

              <div style={{ background: 'var(--bg-card-hover)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)' }}>pH-UP</span>
                  <span style={{ fontSize: '9px', color: 'var(--amber)', fontWeight: 600 }}>
                    {pumpTimestamps.phUp ? formatRelativeTime(new Date(pumpTimestamps.phUp).getTime(), currentTime) : '—'}
                  </span>
                </div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--amber)', marginTop: '2px' }}>
                  {dosing.phUp_ml} <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)' }}>mL</span>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  pH Increase — raises solution acidity
                </div>
              </div>

              <div style={{ background: 'var(--bg-card-hover)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)' }}>pH-DOWN</span>
                  <span style={{ fontSize: '9px', color: 'var(--red)', fontWeight: 600 }}>
                    {pumpTimestamps.phDown ? formatRelativeTime(new Date(pumpTimestamps.phDown).getTime(), currentTime) : '—'}
                  </span>
                </div>
                <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--red)', marginTop: '2px' }}>
                  {dosing.phDown_ml} <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-secondary)' }}>mL</span>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '3px' }}>
                  pH Decrease — lowers solution alkalinity
                </div>
              </div>
            </div>


            {/* Dosing and Pumping Activity Logs Card */}
            <div style={{ marginTop: '12px', borderTop: '1px solid var(--border-color)', paddingTop: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                  Latest Pumping Activity Log
                </span>
                <span style={{ fontSize: '10px', color: 'var(--primary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Clock size={11} /> {latestLog ? formatRelativeTime(latestLog.timestamp, currentTime) : '—'}
                </span>
              </div>

              <div
                onClick={() => setShowLogsModal(true)}
                style={{
                  background: 'var(--bg-card-hover)',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  position: 'relative'
                }}
                title="Click to view complete operational history"
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--primary)', display: 'inline-block' }} />
                    <span style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: '12px' }}>
                      {latestLog ? (latestLog.pumpLabel || latestLog.pump) : '—'}
                    </span>
                    <span style={{ fontSize: '9px', background: 'var(--primary-glow)', color: 'var(--primary)', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                      Latest Live Action
                    </span>
                  </div>
                </div>

                <div style={{ color: 'var(--text-secondary)', fontSize: '11px', marginTop: '5px' }}>
                  Dosed: <b>{latestLog?.dosage ?? '—'}</b> • {latestLog?.action ?? '—'}
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {latestLog?.details ?? ''}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', paddingTop: '6px', borderTop: '1px dashed var(--border-color)', fontSize: '10px', flexWrap: 'wrap', gap: '4px' }}>
                  <span style={{ color: 'var(--text-tertiary)' }}>
                    Logged: <b style={{ color: 'var(--text-main)' }}>{latestLog ? formatPumpDateTime(latestLog) : '—'}</b>
                  </span>
                  <span style={{ color: 'var(--blue)', fontWeight: 600 }}>
                    Click to view full logs from system start ➔
                  </span>
                </div>
              </div>

            </div>
          </div>

          {/* ── CROP GROWTH & HARVEST CALENDAR (Replaced task checklist) ── */}
          <div className="panel-card" style={{ gap: '14px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', width: '100%' }}>
              <div style={{ textAlign: 'left', display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                <div className="panel-card-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: '7px', textAlign: 'left', width: '100%', margin: 0 }}>
                  <Calendar size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                  <span style={{ textAlign: 'left' }}>Crop Growth & Harvest Calendar</span>
                </div>
                <span className="panel-card-subtitle" style={{ margin: '4px 0 0 0', textAlign: 'left' }}>
                  Calculated maturity dates & milestone schedules for multi-crop NFT bays
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                <button
                  onClick={prevMonth}
                  style={{ border: 'none', background: 'var(--bg-panel)', borderRadius: '6px', padding: '4px', cursor: 'pointer', display: 'flex', color: 'var(--text-main)' }}
                  title="Previous Month"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  onClick={resetToCurrentMonth}
                  style={{ border: 'none', background: 'var(--bg-panel)', borderRadius: '6px', padding: '4px 8px', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: 'var(--primary)' }}
                  title="Return to current month"
                >
                  Today
                </button>
                <button
                  onClick={nextMonth}
                  style={{ border: 'none', background: 'var(--bg-panel)', borderRadius: '6px', padding: '4px', cursor: 'pointer', display: 'flex', color: 'var(--text-main)' }}
                  title="Next Month"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            {/* Month Navigator Header & Crop Filter */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-main)' }}>
                {monthYearLabel}
              </span>

              {/* Crop Filter Tabs */}
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setCropCalendarFilter('all')}
                  style={{
                    border: 'none',
                    padding: '3px 8px',
                    borderRadius: '12px',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: cropCalendarFilter === 'all' ? 'var(--primary)' : 'var(--bg-panel)',
                    color: cropCalendarFilter === 'all' ? '#fff' : 'var(--text-secondary)'
                  }}
                >
                  All ({cropSchedules.length})
                </button>
                {['lettuce', 'pechay', 'spinach', 'basil'].map(c => (
                  <button
                    key={c}
                    onClick={() => setCropCalendarFilter(c)}
                    style={{
                      border: 'none',
                      padding: '3px 8px',
                      borderRadius: '12px',
                      fontSize: '10px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textTransform: 'capitalize',
                      background: cropCalendarFilter === c ? 'var(--primary)' : 'var(--bg-panel)',
                      color: cropCalendarFilter === c ? '#fff' : 'var(--text-secondary)'
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {/* Day-by-Day Calendar Grid */}
            <div style={{
              background: 'var(--bg-card-hover)',
              borderRadius: '12px',
              padding: '10px',
              border: '1px solid var(--border-color)'
            }}>
              {/* Day of Week Headers */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center', marginBottom: '6px' }}>
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                  <span key={i} style={{ fontSize: '10px', fontWeight: 800, color: 'var(--text-tertiary)' }}>{d}</span>
                ))}
              </div>

              {/* Month Day Cells */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
                {calendarDays.map((cell, idx) => {
                  if (!cell.isCurrentMonth) {
                    return <div key={idx} style={{ height: '36px', opacity: 0.2 }} />;
                  }

                  const hasHarvest = cell.harvests && cell.harvests.length > 0;
                  const filteredHarvests = hasHarvest ? (cropCalendarFilter === 'all' ? cell.harvests : cell.harvests.filter(h => h.cropKey === cropCalendarFilter)) : [];
                  const isHarvestDay = filteredHarvests.length > 0;
                  const isSelected = selectedCalendarDate && selectedCalendarDate.toDateString() === cell.dateObj.toDateString();

                  return (
                    <div
                      key={idx}
                      onClick={() => setSelectedCalendarDate(isSelected ? null : cell.dateObj)}
                      style={{
                        height: '42px',
                        borderRadius: '8px',
                        padding: '3px',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                        background: isSelected
                          ? 'var(--primary-glow)'
                          : cell.isToday
                          ? 'rgba(59, 130, 246, 0.12)'
                          : isHarvestDay
                          ? 'rgba(16, 185, 129, 0.12)'
                          : 'var(--bg-card)',
                        border: isSelected
                          ? '2px solid var(--primary)'
                          : cell.isToday
                          ? '1px solid var(--blue)'
                          : isHarvestDay
                          ? '1px solid #10b981'
                          : '1px solid var(--border-color)',
                        transition: 'all 0.1s ease'
                      }}
                      title={isHarvestDay ? `Harvest Day: ${filteredHarvests.map(h => `${h.name} (${h.cropName})`).join(', ')}` : `Day ${cell.dayNumber}`}
                    >
                      <span style={{
                        fontSize: '11px',
                        fontWeight: cell.isToday || isHarvestDay ? 800 : 500,
                        color: isHarvestDay ? '#10b981' : cell.isToday ? 'var(--blue)' : 'var(--text-main)'
                      }}>
                        {cell.dayNumber}
                      </span>

                      {isHarvestDay && (
                        <div style={{ display: 'flex', gap: '2px', alignItems: 'center' }}>
                          <span style={{ fontSize: '10px' }}>🌾</span>
                          {filteredHarvests.length > 1 && (
                            <span style={{ fontSize: '9px', fontWeight: 800, color: '#10b981' }}>+{filteredHarvests.length}</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Date Detail Banner */}
            {selectedCalendarDate && (
              <div style={{
                background: 'var(--bg-card-hover)',
                borderRadius: '8px',
                padding: '10px 14px',
                border: '1px solid var(--border-color)',
                fontSize: '11px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}>
                <div>
                  <b style={{ color: 'var(--text-main)' }}>
                    {selectedCalendarDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}:
                  </b>{' '}
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {cropSchedules.filter(c => c.hasValidSchedule && c.expectedHarvestDate.toDateString() === selectedCalendarDate.toDateString()).length > 0
                      ? `Harvest scheduled for ${cropSchedules.filter(c => c.hasValidSchedule && c.expectedHarvestDate.toDateString() === selectedCalendarDate.toDateString()).map(c => `${c.name} (${c.cropName})`).join(', ')}`
                      : 'No harvest scheduled for this date.'}
                  </span>
                </div>
                <button
                  onClick={() => setSelectedCalendarDate(null)}
                  style={{ border: 'none', background: 'transparent', color: 'var(--text-tertiary)', cursor: 'pointer', padding: 0 }}
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {/* Multi-Crop Cultivation Schedules List */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '280px', overflowY: 'auto' }}>
              {cropSchedules
                .filter(c => cropCalendarFilter === 'all' || c.cropKey === cropCalendarFilter)
                .map(crop => {
                  return (
                    <div
                      key={crop.id}
                      style={{
                        background: 'var(--bg-card-hover)',
                        borderRadius: '10px',
                        padding: '12px 14px',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px'
                      }}
                    >
                      {/* Crop & Bay Header */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '14px' }}>{CROP_DETAILS[crop.cropKey]?.emoji || '🌱'}</span>
                          <span style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-main)' }}>
                            {crop.name} • {crop.cropName}
                          </span>
                          <span style={{ fontSize: '10px', fontStyle: 'italic', color: 'var(--text-tertiary)' }}>
                            ({CROP_SPECIES[crop.cropKey]})
                          </span>
                        </div>

                        {/* Stage badge */}
                        <span style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '12px',
                          background: crop.isHarvestReady
                            ? 'rgba(16,185,129,0.15)'
                            : crop.currentStage === 'Vegetative'
                            ? 'var(--primary-glow)'
                            : 'rgba(59,130,246,0.12)',
                          color: crop.isHarvestReady ? '#10b981' : 'var(--primary)'
                        }}>
                          {crop.isHarvestReady ? 'Ready for Harvest!' : crop.currentStage}
                        </span>
                      </div>

                      {crop.hasValidSchedule ? (
                        <>
                          {/* Progress Bar & Maturity Countdown */}
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '3px' }}>
                              <span style={{ color: 'var(--text-tertiary)' }}>
                                Day <b>{crop.daysElapsed}</b> of {crop.maturityDays} • <b>{crop.currentMilestone}</b>
                              </span>
                              <span style={{ fontWeight: 800, color: crop.isHarvestReady ? '#10b981' : 'var(--primary)' }}>
                                {crop.isHarvestReady ? 'Harvest Ready' : `${crop.daysRemaining} days remaining`}
                              </span>
                            </div>

                            <div style={{ width: '100%', height: '6px', background: 'var(--border-color)', borderRadius: '3px', overflow: 'hidden' }}>
                              <div
                                style={{
                                  width: `${crop.progressPct}%`,
                                  height: '100%',
                                  background: crop.isHarvestReady ? '#10b981' : CROP_DETAILS[crop.cropKey]?.color || 'var(--primary)',
                                  borderRadius: '3px',
                                  transition: 'width 0.3s ease'
                                }}
                              />
                            </div>
                          </div>

                          {/* Key Date Information */}
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                            <span>Planted: <b>{crop.plantedDateFormatted}</b></span>
                            <span>Target Harvest: <b style={{ color: 'var(--text-main)' }}>{crop.expectedHarvestDateFormatted}</b></span>
                          </div>
                        </>
                      ) : (
                        <div style={{
                          padding: '8px',
                          borderRadius: '6px',
                          background: 'rgba(239, 68, 68, 0.08)',
                          color: '#ef4444',
                          fontSize: '11px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}>
                          <AlertCircle size={13} />
                          <span>{crop.statusMessage}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      </div>

      {/* ── Full System Logs Modal ── */}
      {showLogsModal && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '16px'
          }}
          onClick={() => setShowLogsModal(false)}
        >
          <div
            style={{
              background: 'var(--bg-card)', borderRadius: '16px',
              boxShadow: '0 24px 64px rgba(0,0,0,0.22)',
              width: '100%', maxWidth: '560px', maxHeight: '80vh',
              display: 'flex', flexDirection: 'column', overflow: 'hidden'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '16px 20px 12px', borderBottom: '1px solid var(--border-color)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileText size={16} style={{ color: 'var(--primary)' }} />
                <span style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-main)' }}>
                  System Operation & Historical Telemetry Logs
                </span>
              </div>
              <button
                onClick={() => setShowLogsModal(false)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--text-tertiary)', display: 'flex' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Mode Switcher Tabs: Pumping Activity vs Historical Sensor Logs */}
            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px',
              padding: '10px 20px', background: 'var(--bg-card-hover)', borderBottom: '1px solid var(--border-color)'
            }}>
              <button
                onClick={() => setModalTab('pumping')}
                style={{
                  padding: '7px 12px', borderRadius: '8px', fontSize: '11px', fontWeight: 700,
                  border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  background: modalTab === 'pumping' ? 'var(--primary)' : 'var(--bg-card)',
                  color: modalTab === 'pumping' ? '#fff' : 'var(--text-secondary)',
                  boxShadow: modalTab === 'pumping' ? '0 2px 6px rgba(16,185,129,0.25)' : 'none'
                }}
              >
                <Droplet size={13} />
                Pumping Activity Logs ({allSystemLogs.length})
              </button>
              <button
                onClick={() => setModalTab('updates')}
                style={{
                  padding: '7px 12px', borderRadius: '8px', fontSize: '11px', fontWeight: 700,
                  border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  background: modalTab === 'updates' ? 'var(--primary)' : 'var(--bg-card)',
                  color: modalTab === 'updates' ? '#fff' : 'var(--text-secondary)',
                  boxShadow: modalTab === 'updates' ? '0 2px 6px rgba(16,185,129,0.25)' : 'none'
                }}
              >
                <FileText size={13} />
                Bay Updates ({bayUpdateLogs.length})
              </button>
              <button
                onClick={() => setModalTab('sensors')}
                style={{
                  padding: '7px 12px', borderRadius: '8px', fontSize: '11px', fontWeight: 700,
                  border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  background: modalTab === 'sensors' ? 'var(--primary)' : 'var(--bg-card)',
                  color: modalTab === 'sensors' ? '#fff' : 'var(--text-secondary)',
                  boxShadow: modalTab === 'sensors' ? '0 2px 6px rgba(16,185,129,0.25)' : 'none'
                }}
              >
                <Activity size={13} />
                Sensor Historical Logs ({sensorLogs.length})
              </button>
            </div>

            {/* Filter + Search Bar */}
            <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--border-color)', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              {modalTab === 'updates' ? (`${bayUpdateLogs.length} bay updates recorded`) : modalTab === 'pumping' ? (
                ['all', 'nutrient', 'ph'].map(f => (
                  <button
                    key={f}
                    onClick={() => setLogFilter(f)}
                    style={{
                      padding: '4px 12px', borderRadius: '20px', fontSize: '11px', fontWeight: 700,
                      border: 'none', cursor: 'pointer', textTransform: 'capitalize',
                      background: logFilter === f ? 'var(--primary)' : 'var(--primary-glow)',
                      color: logFilter === f ? '#fff' : 'var(--primary)'
                    }}
                  >
                    {f === 'all' ? 'All Pumps' : f === 'nutrient' ? 'Nutrients' : 'pH'}
                  </button>
                ))
              ) : modalTab === 'updates' ? (
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-tertiary)' }}>
                  Chronological bay updates • Newest at top
                </span>
              ) : (
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-tertiary)' }}>
                  Chronological records • Newest readings at top
                </span>
              )}
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--bg-input, var(--primary-glow))', borderRadius: '8px', padding: '5px 10px', minWidth: '120px' }}>
                <Search size={12} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
                <input
                  type='text'
                  placeholder={modalTab === 'pumping' ? 'Search pump logs…' : modalTab === 'updates' ? 'Search bay updates…' : 'Search by time, pH, TDS…'}
                  value={logSearch}
                  onChange={e => setLogSearch(e.target.value)}
                  style={{ border: 'none', outline: 'none', background: 'transparent', fontSize: '12px', color: 'var(--text-main)', width: '100%' }}
                />
              </div>
            </div>
            {/* Log Entries View */}
            <div style={{ overflowY: 'auto', flex: 1, padding: '12px 20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {modalTab === 'updates' ? (
                (() => {
                  const q = logSearch.toLowerCase();
                  const filtered = bayUpdateLogs.filter(log => !q || log.bayName?.toLowerCase().includes(q) || (log.changes || []).some(c => c.toLowerCase().includes(q)));
                  if (filtered.length === 0) {
                    return (
                      <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-tertiary)', fontSize: '13px' }}>
                        No bay update logs recorded yet. Edit a bay to record an update.
                      </div>
                    );
                  }
                  return filtered.map((log) => (
                    <div key={log.id} style={{ padding: '12px 14px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-main)' }}>{log.bayName}</span>
                        <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{log.label}</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', fontSize: '11px', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                        <span>Height: <strong>{log.plantHeight} cm</strong></span>
                        <span>•</span>
                        <span>Leaves: <strong>{log.leafCount}</strong></span>
                        <span>•</span>
                        <span>Health: <strong>{log.health}%</strong></span>
                        <span>•</span>
                        <span>Stage: <strong>{log.stage}</strong></span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--primary)', fontWeight: 600 }}>
                        {(log.changes || []).join(' | ')}
                      </div>
                    </div>
                  ));
                })()
              ) : modalTab === 'pumping' ? (
                (() => {
                  const filtered = allSystemLogs.filter(log => {
                    const matchesFilter = logFilter === 'all' || log.type === logFilter;
                    const q = logSearch.toLowerCase();
                    const pumpName = String(log.pumpLabel || log.pump || '').toLowerCase();
                    const dateTimeStr = formatPumpDateTime(log).toLowerCase();
                    const matchesSearch = !q ||
                      pumpName.includes(q) ||
                      dateTimeStr.includes(q) ||
                      String(log.action || '').toLowerCase().includes(q) ||
                      String(log.details || '').toLowerCase().includes(q) ||
                      String(log.dosage || '').toLowerCase().includes(q);
                    return matchesFilter && matchesSearch;
                  });

                  if (filtered.length === 0) {
                    return (
                      <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-tertiary)', fontSize: '13px' }}>
                        No pumping logs found.
                      </div>
                    );
                  }

                  return filtered.map(log => (
                    <div key={log.id} style={{
                      background: log.type === 'ph'
                        ? (log.direction === 'up' ? 'rgba(16,185,129,0.07)' : 'rgba(239,68,68,0.07)')
                        : 'rgba(59,130,246,0.07)',
                      borderRadius: '10px',
                      padding: '10px 14px',
                      borderLeft: `3px solid ${log.type === 'ph' ? (log.direction === 'up' ? '#10b981' : '#ef4444') : 'var(--primary)'}`,
                      display: 'flex', flexDirection: 'column', gap: '3px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: '12px', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          {log.type === 'ph'
                            ? (log.direction === 'up' ? <ArrowUp size={11} style={{ color: '#10b981' }} /> : <ArrowDown size={11} style={{ color: '#ef4444' }} />)
                            : <Activity size={11} style={{ color: 'var(--primary)' }} />
                          }
                          {log.pumpLabel || log.pump}
                        </span>
                        <span style={{ fontSize: '10px', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                          {formatPumpDateTime(log)} • {formatRelativeTime(log.timestamp, currentTime)}
                        </span>
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{log.action}</span>
                      <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{log.details}</span>
                      <span style={{
                        alignSelf: 'flex-start', fontSize: '10px', fontWeight: 700,
                        background: log.type === 'ph' ? (log.direction === 'up' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)') : 'var(--primary-glow)',
                        color: log.type === 'ph' ? (log.direction === 'up' ? '#10b981' : '#ef4444') : 'var(--primary)',
                        padding: '2px 7px', borderRadius: '5px', marginTop: '2px'
                      }}>
                        {log.dosage}
                      </span>
                    </div>
                  ));
                })()
              ) : (
                (() => {
                  const filtered = sensorLogs.filter(log => {
                    const q = logSearch.toLowerCase();
                    if (!q) return true;
                    return (
                      String(log.time || '').toLowerCase().includes(q) ||
                      String(log.date || '').toLowerCase().includes(q) ||
                      String(log.ph ?? '').includes(q) ||
                      String(log.tds ?? '').includes(q) ||
                      String(log.waterLevel ?? '').includes(q)
                    );
                  });

                  if (filtered.length === 0) {
                    return (
                      <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-tertiary)', fontSize: '13px' }}>
                        No historical sensor records recorded yet.
                      </div>
                    );
                  }

                  return filtered.map((entry, idx) => (
                    <div key={entry.id || entry.timestamp || idx} style={{
                      background: 'var(--bg-card-hover)',
                      borderRadius: '10px',
                      padding: '10px 14px',
                      border: '1px solid var(--border-color)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px dashed var(--border-color)', paddingBottom: '4px' }}>
                        <span style={{ fontWeight: 700, fontSize: '11px', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Clock size={11} style={{ color: 'var(--primary)' }} />
                          {entry.date ? `${entry.date} ${entry.time || ''}` : entry.time || 'Reading'}
                        </span>
                        <span style={{ fontSize: '10px', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                          {formatRelativeTime(entry.timestamp, currentTime)}
                        </span>
                      </div>

                      {/* Precise decimal sensor parameters */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginTop: '4px' }}>
                        <div style={{ background: 'var(--bg-card)', padding: '6px 8px', borderRadius: '6px' }}>
                          <div style={{ fontSize: '9px', fontWeight: 700, color: 'var(--text-tertiary)' }}>pH</div>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--primary)' }}>{entry.ph ?? '—'}</div>
                        </div>
                        <div style={{ background: 'var(--bg-card)', padding: '6px 8px', borderRadius: '6px' }}>
                          <div style={{ fontSize: '9px', fontWeight: 700, color: 'var(--text-tertiary)' }}>TDS</div>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--blue)' }}>{entry.tds ?? '—'} <span style={{ fontSize: '9px' }}>ppm</span></div>
                        </div>
                        <div style={{ background: 'var(--bg-card)', padding: '6px 8px', borderRadius: '6px' }}>
                          <div style={{ fontSize: '9px', fontWeight: 700, color: 'var(--text-tertiary)' }}>Water Temp</div>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--amber)' }}>{entry.waterTemp ?? '—'}°C</div>
                        </div>
                        <div style={{ background: 'var(--bg-card)', padding: '6px 8px', borderRadius: '6px' }}>
                          <div style={{ fontSize: '9px', fontWeight: 700, color: 'var(--text-tertiary)' }}>Water Level</div>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: '#10b981' }}>{entry.waterLevel ?? '—'} <span style={{ fontSize: '9px' }}>cm</span></div>
                        </div>
                      </div>
                    </div>
                  ));
                })()
              )}
            </div>

            {/* Footer */}
            <div style={{ padding: '10px 20px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                {modalTab === 'pumping'
                  ? `${allSystemLogs.length} total pump events • Historical logs preserved`
                  : `${sensorLogs.length} historical sensor readings • Never overwritten`}
              </span>
              <button
                onClick={() => setShowLogsModal(false)}
                style={{ padding: '5px 14px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, border: 'none', background: 'var(--primary)', color: '#fff', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
