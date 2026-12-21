import React, { useState, useRef, useEffect } from 'react';
import { X, Edit3, Check, RotateCcw, Plus, Upload, Move, Trash2, Image as ImageIcon, MapPin, History } from 'lucide-react';
import { calculateBayPHI, DEFAULT_PHI_EXPECTATIONS } from '../../shared/phiUtils';
import { GREENHOUSE_SECTIONS, CROP_SPECIES } from '../../shared/constants';
import { getDashboardConfigFromFirebase, saveDashboardConfigKeyToFirebase } from '../../shared/firebaseService';

const DEFAULT_BG_IMAGE = '/images/hydro-bg.jpg';
const MAP_HISTORY_STORAGE_KEY = 'hydrosmart_map_history';
const ACTIVE_MAP_ID_STORAGE_KEY = 'hydrosmart_active_map_id';

const cloneSections = (sections) =>
  (Array.isArray(sections) ? sections : GREENHOUSE_SECTIONS).map(s => ({ ...s }));

const compressImageDataUrl = (dataUrl, maxDim = 1280, quality = 0.8) =>
  new Promise((resolve) => {
    if (!dataUrl || dataUrl.length < 350000) {
      resolve(dataUrl);
      return;
    }
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });

const formatHistoryTime = (isoString) => {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    return '';
  }
};

export default function MapTab({
  activeSectionId,
  setActiveSectionId,
  activeSectionData,
  activeSectionSensors,
  getSectionHealthColor,
  greenhouseSections = GREENHOUSE_SECTIONS,
  updateGreenhouseSection,
  setGreenhouseSections,
  bayUpdateLogs = [],
  phiExpectations = DEFAULT_PHI_EXPECTATIONS
}) {
  const [isEditingSection, setIsEditingSection] = useState(false);
  const [isAdjustingPositions, setIsAdjustingPositions] = useState(false);
  const [draggingSectionId, setDraggingSectionId] = useState(null);
  
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const uploadModeRef = useRef('replace'); // 'replace' | 'new'

  // Background image state with persistence
  const [mapBgImage, setMapBgImage] = useState(() => {
    try {
      return localStorage.getItem('hydrosmart_map_bg_image') || DEFAULT_BG_IMAGE;
    } catch (e) {
      return DEFAULT_BG_IMAGE;
    }
  });

  // History of uploaded map images and their designated bays
  const [mapHistory, setMapHistory] = useState(() => {
    try {
      const saved = localStorage.getItem(MAP_HISTORY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    let currentBg = DEFAULT_BG_IMAGE;
    try {
      currentBg = localStorage.getItem('hydrosmart_map_bg_image') || DEFAULT_BG_IMAGE;
    } catch (e) {}
    return [{
      id: 'initial-map',
      label: currentBg === DEFAULT_BG_IMAGE ? 'Default Greenhouse' : 'Current Map',
      image: currentBg,
      uploadedAt: new Date().toISOString(),
      sections: cloneSections(greenhouseSections)
    }];
  });

  const [activeMapId, setActiveMapId] = useState(() => {
    try {
      const savedId = localStorage.getItem(ACTIVE_MAP_ID_STORAGE_KEY);
      if (savedId) return savedId;
    } catch (e) {}
    return 'initial-map';
  });
  const hasHydratedRemoteRef = useRef(false);

  // Hydrate mapHistory & activeMapId from Firebase /dashboard_config on mount (cross-device sync)
  useEffect(() => {
    let mounted = true;
    getDashboardConfigFromFirebase().then((cfg) => {
      if (!mounted) return;
      if (cfg && Array.isArray(cfg.map_history) && cfg.map_history.length > 0) {
        const remoteId = cfg.active_map_id && cfg.map_history.some(m => m.id === cfg.active_map_id)
          ? cfg.active_map_id
          : cfg.map_history[0].id;
        const activeEntry = cfg.map_history.find(m => m.id === remoteId) || cfg.map_history[0];
        setMapHistory(cfg.map_history);
        setActiveMapId(remoteId);
        if (activeEntry?.image) {
          setMapBgImage(activeEntry.image);
          try {
            if (activeEntry.image === DEFAULT_BG_IMAGE) {
              localStorage.removeItem('hydrosmart_map_bg_image');
            } else {
              localStorage.setItem('hydrosmart_map_bg_image', activeEntry.image);
            }
          } catch (e) {}
        }
      }
      hasHydratedRemoteRef.current = true;
    });
    return () => { mounted = false; };
  }, []);

  // Persist mapHistory & activeMapId to localStorage and Firebase /dashboard_config
  useEffect(() => {
    try {
      localStorage.setItem(MAP_HISTORY_STORAGE_KEY, JSON.stringify(mapHistory));
    } catch (err) {
      console.warn('Could not store map history in localStorage:', err);
    }
    if (!hasHydratedRemoteRef.current) return;
    const timer = setTimeout(() => {
      saveDashboardConfigKeyToFirebase('map_history', mapHistory);
    }, 450);
    return () => clearTimeout(timer);
  }, [mapHistory]);

  useEffect(() => {
    try {
      if (activeMapId) {
        localStorage.setItem(ACTIVE_MAP_ID_STORAGE_KEY, activeMapId);
      }
    } catch (e) {}
    if (!hasHydratedRemoteRef.current || !activeMapId) return;
    saveDashboardConfigKeyToFirebase('active_map_id', activeMapId);
  }, [activeMapId]);

  // Keep the active history entry's designated bays synced with edits to greenhouseSections
  useEffect(() => {
    if (!activeMapId || !Array.isArray(greenhouseSections)) return;
    setMapHistory(prev => {
      const idx = prev.findIndex(item => item.id === activeMapId);
      if (idx === -1) return prev;
      const next = [...prev];
      next[idx] = {
        ...next[idx],
        sections: cloneSections(greenhouseSections)
      };
      return next;
    });
  }, [greenhouseSections, activeMapId]);

  const [editForm, setEditForm] = useState({
    name: '',
    cropKey: 'lettuce',
    baseHealth: 90,
    plantHeight: '',
    leafCount: '',
    fertPlanned: '20/09/2024 - Hi-Fos',
    plantedDate: '',
    stage: 'Seedling',
    x: 50,
    y: 50
  });

  const handleBgImageUpload = (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      const mode = uploadModeRef.current;
      const reader = new FileReader();
      reader.onload = async (event) => {
        const rawResult = event.target.result;
        const result = await compressImageDataUrl(rawResult);
        const fileLabel = file.name ? file.name.replace(/\.[^/.]+$/, '') : 'Uploaded Map';

        if (mode === 'new') {
          // Upload New Map: add a new snapshot to Map & Bay History
          const newId = `map-${Date.now()}`;
          const currentSections = cloneSections(greenhouseSections);
          const newEntry = {
            id: newId,
            label: fileLabel,
            image: result,
            uploadedAt: new Date().toISOString(),
            sections: currentSections
          };
          setMapHistory(prev => [newEntry, ...prev.slice(0, 14)]);
          setActiveMapId(newId);
        } else {
          // Change Map Image: only replace the picture of the currently active map
          setMapHistory(prev => {
            const idx = prev.findIndex(item => item.id === activeMapId);
            if (idx === -1) {
              const fallbackId = activeMapId || `map-${Date.now()}`;
              return [{
                id: fallbackId,
                label: fileLabel,
                image: result,
                uploadedAt: new Date().toISOString(),
                sections: cloneSections(greenhouseSections)
              }, ...prev];
            }
            const next = [...prev];
            next[idx] = {
              ...next[idx],
              image: result
            };
            return next;
          });
        }

        setMapBgImage(result);
        try {
          localStorage.setItem('hydrosmart_map_bg_image', result);
        } catch (err) {
          console.warn('Could not store map background image in localStorage:', err);
        }
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    }
  };

  const handleSelectHistoryMap = (entry) => {
    if (!entry) return;
    setActiveMapId(entry.id);
    setMapBgImage(entry.image || DEFAULT_BG_IMAGE);
    try {
      if (entry.image === DEFAULT_BG_IMAGE) {
        localStorage.removeItem('hydrosmart_map_bg_image');
      } else {
        localStorage.setItem('hydrosmart_map_bg_image', entry.image);
      }
    } catch (e) {}

    const restoredSections = cloneSections(entry.sections);
    if (setGreenhouseSections) {
      setGreenhouseSections(restoredSections);
      try {
        localStorage.setItem('hydrosmart_greenhouse_sections', JSON.stringify(restoredSections));
      } catch (e) {}
    }
    if (restoredSections.length > 0 && !restoredSections.some(s => s.id === activeSectionId)) {
      setActiveSectionId(restoredSections[0].id);
    }
    setIsEditingSection(false);
    setIsAdjustingPositions(false);
  };

  const handleDeleteHistoryMap = (e, id) => {
    e.stopPropagation();
    if (mapHistory.length <= 1) return;
    const remaining = mapHistory.filter(item => item.id !== id);
    setMapHistory(remaining);
    if (activeMapId === id && remaining.length > 0) {
      handleSelectHistoryMap(remaining[0]);
    }
  };

  const handleResetBgImage = () => {
    const defaultEntry = mapHistory.find(item => item.image === DEFAULT_BG_IMAGE);
    if (defaultEntry) {
      handleSelectHistoryMap(defaultEntry);
      return;
    }
    const newId = `map-default-${Date.now()}`;
    const currentSections = cloneSections(greenhouseSections);
    const newEntry = {
      id: newId,
      label: 'Default Greenhouse',
      image: DEFAULT_BG_IMAGE,
      uploadedAt: new Date().toISOString(),
      sections: currentSections
    };
    setMapHistory(prev => [newEntry, ...prev]);
    setActiveMapId(newId);
    setMapBgImage(DEFAULT_BG_IMAGE);
    try {
      localStorage.removeItem('hydrosmart_map_bg_image');
    } catch (e) {}
  };

  const startEditing = () => {
    if (!activeSectionData) return;
    const computedHealth = activeSectionData.health ?? (activeSectionData.id === 4 ? 41 : (activeSectionData.id === 2 || activeSectionData.id === 7 ? 75 : activeSectionData.baseHealth));
    setEditForm({
      name: activeSectionData.name,
      cropKey: activeSectionData.cropKey,
      baseHealth: computedHealth,
      plantHeight: activeSectionData.plantHeight ?? '',
      leafCount: activeSectionData.leafCount ?? '',
      fertPlanned: activeSectionData.fertPlanned || '20/09/2024 - Hi-Fos',
      plantedDate: activeSectionData.plantedDate || '',
      stage: activeSectionData.stage || 'Seedling',
      x: activeSectionData.x ?? 50,
      y: activeSectionData.y ?? 50
    });
    setIsEditingSection(true);
  };

  const handleSaveSection = () => {
    if (updateGreenhouseSection && activeSectionData) {
      updateGreenhouseSection(activeSectionData.id, {
        name: editForm.name,
        cropKey: editForm.cropKey,
        baseHealth: Number(editForm.baseHealth),
        health: Number(editForm.baseHealth),
        plantHeight: editForm.plantHeight,
        leafCount: editForm.leafCount,
        fertPlanned: editForm.fertPlanned,
        plantedDate: editForm.plantedDate,
        lastRecordedAt: new Date().toISOString(),
        stage: editForm.stage,
        x: Number(editForm.x),
        y: Number(editForm.y)
      });
    }
    setIsEditingSection(false);
  };

  const handleResetSections = () => {
    if (setGreenhouseSections) {
      setGreenhouseSections(GREENHOUSE_SECTIONS);
      try {
        localStorage.removeItem('hydrosmart_greenhouse_sections');
      } catch (e) {}
    }
    setIsEditingSection(false);
    setIsAdjustingPositions(false);
  };

  const handleAddSection = () => {
    const list = greenhouseSections && greenhouseSections.length > 0 ? greenhouseSections : GREENHOUSE_SECTIONS;
    const nextId = list.length > 0 ? Math.max(...list.map(s => s.id)) + 1 : 1;
    const newSection = {
      id: nextId,
      name: `Bay ${nextId}`,
      cropKey: 'lettuce',
      baseHealth: 90,
      area: '25 m²',
      lastWatered: new Date().toLocaleDateString('en-GB'),
      fertPlanned: 'Scheduled',
      centralHub: 'Pi Zero 2 W',
      sensorNode: 'ESP32',
      x: Math.round(20 + (nextId % 5) * 15),
      y: Math.round(30 + (nextId % 3) * 20)
    };

    if (setGreenhouseSections) {
      const updated = [...list, newSection];
      setGreenhouseSections(updated);
      try {
        localStorage.setItem('hydrosmart_greenhouse_sections', JSON.stringify(updated));
      } catch (e) {}
      setActiveSectionId(nextId);
      setIsAdjustingPositions(true);
    }
  };

  const handleDeleteSection = (id) => {
    const list = greenhouseSections && greenhouseSections.length > 0 ? greenhouseSections : GREENHOUSE_SECTIONS;
    if (list.length <= 1) return;
    if (setGreenhouseSections) {
      const updated = list.filter(s => s.id !== id);
      setGreenhouseSections(updated);
      try {
        localStorage.setItem('hydrosmart_greenhouse_sections', JSON.stringify(updated));
      } catch (e) {}
      if (activeSectionId === id) {
        setActiveSectionId(updated[0]?.id || null);
      }
    }
  };

  // Dragging handler for interactive hotspot placement
  const handleHotspotMouseDown = (e, sectionId) => {
    if (!isAdjustingPositions) return;
    e.preventDefault();
    e.stopPropagation();
    setDraggingSectionId(sectionId);
    setActiveSectionId(sectionId);

    const handleMouseMove = (moveEvent) => {
      if (!canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      let xPct = Math.round(((moveEvent.clientX - rect.left) / rect.width) * 100);
      let yPct = Math.round(((moveEvent.clientY - rect.top) / rect.height) * 100);
      xPct = Math.max(3, Math.min(95, xPct));
      yPct = Math.max(4, Math.min(94, yPct));

      if (updateGreenhouseSection) {
        updateGreenhouseSection(sectionId, { x: xPct, y: yPct });
      }
    };

    const handleMouseUp = () => {
      setDraggingSectionId(null);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleCanvasClick = (e) => {
    if (!isAdjustingPositions || !activeSectionId || !canvasRef.current) return;
    // If clicking directly on empty canvas area, move selected pin there
    if (e.target.classList.contains('map-hotspot') || e.target.closest('.map-hotspot')) return;
    const rect = canvasRef.current.getBoundingClientRect();
    let xPct = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    let yPct = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    xPct = Math.max(3, Math.min(95, xPct));
    yPct = Math.max(4, Math.min(94, yPct));
    if (updateGreenhouseSection) {
      updateGreenhouseSection(activeSectionId, { x: xPct, y: yPct });
    }
  };

  const sectionsToRender = greenhouseSections && greenhouseSections.length > 0 ? greenhouseSections : GREENHOUSE_SECTIONS;
  const isCustomBg = mapBgImage !== '/images/hydro-bg.jpg';

  return (
    <div className="map-view-container fade-in">
      {/* Hidden File Input for Background Image Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleBgImageUpload}
        style={{ display: 'none' }}
      />

      {/* Left Panel: Overall Health & Section List */}
      <div className="map-left-panel">
        <div className="overall-health-card">
          <div className="overall-health-number">92%</div>
          <div className="overall-health-details">
            <span className="overall-health-badge">Good Health</span>
            <div className="overall-health-desc">Crops are growing normally and showing stable nutrient absorption.</div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 4px', margin: '4px 0' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>
            Greenhouse Bays ({sectionsToRender.length})
          </span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              onClick={handleAddSection}
              title="Add a new greenhouse bay"
              style={{
                border: 'none', background: 'var(--primary-glow)', color: 'var(--primary)',
                borderRadius: '4px', padding: '2px 6px', cursor: 'pointer',
                fontSize: '11px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '3px'
              }}
            >
              <Plus size={11} /> Add
            </button>
            <button
              onClick={handleResetSections}
              title="Reset layout to default"
              style={{ border: 'none', background: 'transparent', color: 'var(--text-tertiary)', cursor: 'pointer', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}
            >
              <RotateCcw size={11} /> Reset
            </button>
          </div>
        </div>

        <div className="sections-list">
          {sectionsToRender.map(s => {
            const computedHealth = s.health ?? (s.id === 4 ? 41 : (s.id === 2 || s.id === 7 ? 75 : s.baseHealth));
            const healthColor = getSectionHealthColor(computedHealth);
            return (
              <div
                className={`section-item-row ${activeSectionId === s.id ? 'active' : ''}`}
                key={s.id}
                onClick={() => {
                  setActiveSectionId(s.id);
                  setIsEditingSection(false);
                }}
              >
                <div>
                  <div className="section-item-name">{s.name}</div>
                  <div className="section-item-crop">
                    {s.cropKey.charAt(0).toUpperCase() + s.cropKey.slice(1)} • {s.area}
                    <span style={{ marginLeft: '4px', opacity: 0.6 }}>({s.x || 50}%, {s.y || 50}%)</span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span className={`section-health-badge ${healthColor}`}>
                    {computedHealth}%
                  </span>
                  {sectionsToRender.length > 1 && (
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDeleteSection(s.id); }}
                      title="Delete this bay"
                      style={{ border: 'none', background: 'transparent', color: 'var(--text-tertiary)', cursor: 'pointer', padding: '2px' }}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Center Panel: Greenhouse Image Hotspots */}
      <div className="map-canvas-container">
        <div className="map-canvas-header" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div className="drawer-title-group">
            <span className="drawer-title" style={{ fontSize: '15px' }}>Greenhouse Layout Map</span>
            <span className="drawer-subtitle">
              {isAdjustingPositions
                ? '📍 Click & drag markers to reposition them to match your physical greenhouse layout'
                : 'Click markers to overlay section parameters or edit section details'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {/* Change current map picture only */}
            <button
              onClick={() => { uploadModeRef.current = 'replace'; fileInputRef.current?.click(); }}
              title="Replace the current map's picture without creating a new history entry"
              style={{
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: '5px 9px', borderRadius: '6px', fontSize: '11px', fontWeight: 600,
                border: '1px solid var(--border-color)', background: 'var(--bg-panel)',
                color: 'var(--text-main)', cursor: 'pointer'
              }}
            >
              <ImageIcon size={12} style={{ color: 'var(--primary)' }} />
              Change Map Image
            </button>

            {/* Upload a brand new map into Map & Bay History */}
            <button
              onClick={() => { uploadModeRef.current = 'new'; fileInputRef.current?.click(); }}
              title="Upload a new map image as a new entry in Map & Bay History"
              style={{
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: '5px 9px', borderRadius: '6px', fontSize: '11px', fontWeight: 600,
                border: '1px solid var(--border-color)', background: 'var(--bg-panel)',
                color: 'var(--text-main)', cursor: 'pointer'
              }}
            >
              <Upload size={12} style={{ color: 'var(--primary)' }} />
              Upload New Map Image
            </button>

            {isCustomBg && (
              <button
                onClick={handleResetBgImage}
                title="Reset background image to default"
                style={{
                  display: 'flex', alignItems: 'center', gap: '3px',
                  padding: '5px 8px', borderRadius: '6px', fontSize: '11px',
                  border: '1px solid var(--border-color)', background: 'var(--bg-panel)',
                  color: 'var(--text-tertiary)', cursor: 'pointer'
                }}
              >
                <RotateCcw size={11} /> Reset Img
              </button>
            )}

            {/* Adjust Section Placement Mode Toggle */}
            <button
              onClick={() => setIsAdjustingPositions(!isAdjustingPositions)}
              title={isAdjustingPositions ? "Finish placement editing" : "Move & adjust section marker placement"}
              style={{
                display: 'flex', alignItems: 'center', gap: '4px',
                padding: '5px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 700,
                border: 'none', cursor: 'pointer',
                background: isAdjustingPositions ? 'var(--primary)' : 'var(--primary-glow)',
                color: isAdjustingPositions ? '#fff' : 'var(--primary)'
              }}
            >
              <Move size={12} />
              {isAdjustingPositions ? 'Done Moving' : 'Move Sections'}
            </button>
          </div>
        </div>

        {/* Position Adjustment Notification Bar */}
        {isAdjustingPositions && (
          <div style={{
            background: 'var(--primary-glow)',
            color: 'var(--primary)',
            padding: '7px 14px',
            fontSize: '11px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid var(--border-color)'
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Move size={13} />
              <b>Placement Mode Active:</b> Drag any bay marker directly on the image, or click to move selected bay #{activeSectionId || 1}.
            </span>
            <button
              onClick={() => setIsAdjustingPositions(false)}
              style={{
                border: 'none', background: 'var(--primary)', color: '#fff',
                borderRadius: '4px', padding: '2px 8px', fontSize: '11px', fontWeight: 700, cursor: 'pointer'
              }}
            >
              Done
            </button>
          </div>
        )}

        <div
          ref={canvasRef}
          className="map-canvas-view"
          onClick={handleCanvasClick}
          style={{
            cursor: isAdjustingPositions ? 'crosshair' : 'default',
            position: 'relative',
            overflow: 'hidden'
          }}
        >
          <img
            src={mapBgImage}
            className="map-bg-image"
            alt="Greenhouse Map background"
            onError={(e) => {
              // Fallback if custom uploaded image has broken URL
              e.target.src = '/images/hydro-bg.jpg';
            }}
          />

          {sectionsToRender.map(s => {
            const computedHealth = s.health ?? (s.id === 4 ? 41 : (s.id === 2 || s.id === 7 ? 75 : s.baseHealth));
            const healthColor = getSectionHealthColor(computedHealth);
            const isDragging = draggingSectionId === s.id;
            const isSelected = activeSectionId === s.id;

            return (
              <div
                key={s.id}
                className={`map-hotspot ${isSelected ? 'active' : ''} health-${healthColor}`}
                style={{
                  left: `${s.x || 50}%`,
                  top: `${s.y || 50}%`,
                  cursor: isAdjustingPositions ? (isDragging ? 'grabbing' : 'grab') : 'pointer',
                  transform: isDragging ? 'scale(1.35)' : isSelected ? 'scale(1.2)' : 'scale(1)',
                  boxShadow: isAdjustingPositions ? '0 0 10px rgba(16,185,129,0.7), 0 4px 12px rgba(0,0,0,0.3)' : undefined,
                  transition: isDragging ? 'none' : 'all 0.15s ease'
                }}
                onMouseDown={(e) => handleHotspotMouseDown(e, s.id)}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveSectionId(s.id);
                  if (!isAdjustingPositions) {
                    setIsEditingSection(false);
                  }
                }}
                title={isAdjustingPositions ? `Drag Bay ${s.id} to reposition` : `Bay ${s.id}: ${s.name}`}
              >
                {s.id}
                {(isSelected || isAdjustingPositions) && (
                  <span className="map-hotspot-label" style={{
                    background: isAdjustingPositions ? 'rgba(16,185,129,0.9)' : 'rgba(0,0,0,0.85)'
                  }}>
                    {s.name} {isAdjustingPositions ? `(${s.x}%, ${s.y}%)` : ''}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Uploaded Map & Designated Bays History Strip */}
        <div className="map-history-strip">
          <div className="map-history-header">
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, color: 'var(--text-main)' }}>
              <History size={13} style={{ color: 'var(--primary)' }} />
              Map &amp; Bay History ({mapHistory.length})
            </span>
            <span style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
              Select any snapshot to view its image &amp; designated bays
            </span>
          </div>

          <div className="map-history-list">
            {mapHistory.map((entry) => {
              const isCurrent = entry.id === activeMapId;
              const bayCount = Array.isArray(entry.sections) ? entry.sections.length : 0;
              return (
                <div
                  key={entry.id}
                  className={`map-history-item ${isCurrent ? 'active' : ''}`}
                  onClick={() => handleSelectHistoryMap(entry)}
                  title={`${entry.label} (${bayCount} bays) — ${formatHistoryTime(entry.uploadedAt)}`}
                >
                  <img
                    src={entry.image || DEFAULT_BG_IMAGE}
                    alt={entry.label}
                    className="map-history-thumb"
                    onError={(e) => { e.target.src = DEFAULT_BG_IMAGE; }}
                  />
                  <div className="map-history-meta">
                    <div className="map-history-name">{entry.label}</div>
                    <div className="map-history-sub">
                      {bayCount} {bayCount === 1 ? 'bay' : 'bays'} • {formatHistoryTime(entry.uploadedAt)}
                    </div>
                  </div>
                  {mapHistory.length > 1 && (
                    <button
                      type="button"
                      className="map-history-delete-btn"
                      onClick={(e) => handleDeleteHistoryMap(e, entry.id)}
                      title="Remove from history"
                      aria-label={`Remove ${entry.label} from history`}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Panel: Detail Panel Drawer (Editable by User) */}
      <div className="map-right-panel">
        {activeSectionData && activeSectionSensors && (
          <div className="section-drawer-card fade-in">
            <div className="drawer-header">
              <div className="drawer-title-group">
                <span className="drawer-title">{activeSectionData.name}</span>
                <span className="drawer-subtitle">{CROP_SPECIES[activeSectionData.cropKey] || activeSectionData.cropKey}</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {!isEditingSection ? (
                  <button
                    onClick={startEditing}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'var(--primary-glow)',
                      color: 'var(--primary)',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Edit3 size={12} /> Edit
                  </button>
                ) : (
                  <button
                    onClick={handleSaveSection}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'var(--primary)',
                      color: 'white',
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Check size={12} /> Save
                  </button>
                )}
                <button className="drawer-close-btn" onClick={() => { setActiveSectionId(null); setIsEditingSection(false); }}>
                  <X size={12} />
                </button>
              </div>
            </div>

            {/* Editable Form Mode */}
            {isEditingSection ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} className="fade-in">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Section Name</span>
                  <input
                    type="text"
                    value={editForm.name}
                    onChange={(e) => setEditForm(prev => ({ ...prev, name: e.target.value }))}
                    style={{ padding: '6px 8px', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)', color: 'var(--text-main)', outline: 'none', fontWeight: 600 }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Crop Species</span>
                  <select
                    value={editForm.cropKey}
                    onChange={(e) => setEditForm(prev => ({ ...prev, cropKey: e.target.value }))}
                    style={{ padding: '6px 8px', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)', color: 'var(--text-main)', outline: 'none' }}
                  >
                    <option value="lettuce">Lettuce (Lactuca sativa)</option>
                    <option value="pechay">Pechay (Brassica rapa)</option>
                    <option value="spinach">Spinach (Spinacia oleracea)</option>
                    <option value="basil">Basil (Ocimum basilicum)</option>
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Health Index</span>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--primary)' }}>{editForm.baseHealth}%</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    value={editForm.baseHealth}
                    onChange={(e) => setEditForm(prev => ({ ...prev, baseHealth: Number(e.target.value) }))}
                    style={{ accentColor: 'var(--primary)', cursor: 'pointer' }}
                  />
                </div>

                {/* Map Placement Coordinates (X and Y percentage sliders) */}
                <div style={{ background: 'var(--bg-card-hover)', padding: '10px', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <MapPin size={11} /> Map Coordinates Placement
                  </span>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                      <span className="text-secondary">Horizontal X Position</span>
                      <b>{editForm.x}%</b>
                    </div>
                    <input
                      type="range"
                      min="3"
                      max="95"
                      value={editForm.x}
                      onChange={(e) => setEditForm(prev => ({ ...prev, x: Number(e.target.value) }))}
                      style={{ accentColor: 'var(--primary)', width: '100%', cursor: 'pointer' }}
                    />
                  </div>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                      <span className="text-secondary">Vertical Y Position</span>
                      <b>{editForm.y}%</b>
                    </div>
                    <input
                      type="range"
                      min="4"
                      max="94"
                      value={editForm.y}
                      onChange={(e) => setEditForm(prev => ({ ...prev, y: Number(e.target.value) }))}
                      style={{ accentColor: 'var(--primary)', width: '100%', cursor: 'pointer' }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Plant Height (cm)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={editForm.plantHeight}
                    onChange={(e) => setEditForm(prev => ({ ...prev, plantHeight: e.target.value }))}
                    placeholder="e.g. 24.5"
                    style={{ padding: '6px 8px', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)', color: 'var(--text-main)', outline: 'none' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Number of Leaves</span>
                  <input
                    type="number"
                    min="0"
                    value={editForm.leafCount}
                    onChange={(e) => setEditForm(prev => ({ ...prev, leafCount: e.target.value }))}
                    placeholder="e.g. 16"
                    style={{ padding: '6px 8px', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)', color: 'var(--text-main)', outline: 'none' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Fertilization Schedule</span>
                  <input
                    type="text"
                    value={editForm.fertPlanned}
                    onChange={(e) => setEditForm(prev => ({ ...prev, fertPlanned: e.target.value }))}
                    placeholder="e.g. 20/09/2024 - Hi-Fos"
                    style={{ padding: '6px 8px', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)', color: 'var(--text-main)', outline: 'none' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Planting Date</span>
                  <input
                    type="date"
                    value={editForm.plantedDate}
                    onChange={(e) => setEditForm(prev => ({ ...prev, plantedDate: e.target.value }))}
                    style={{ padding: '6px 8px', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)', color: 'var(--text-main)', outline: 'none' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Growth Stage</span>
                  <select
                    value={editForm.stage}
                    onChange={(e) => setEditForm(prev => ({ ...prev, stage: e.target.value }))}
                    style={{ padding: '6px 8px', fontSize: '12px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-panel)', color: 'var(--text-main)', outline: 'none' }}
                  >
                    <option value="Seedling">Seedling</option>
                    <option value="Vegetative">Vegetative</option>
                    <option value="Flowering">Flowering</option>
                    <option value="Harvest Ready">Harvest Ready</option>
                  </select>
                </div>

                <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                  <button
                    onClick={handleSaveSection}
                    style={{ flex: 1, padding: '8px', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Save Section
                  </button>
                  <button
                    onClick={() => setIsEditingSection(false)}
                    style={{ padding: '8px 12px', background: 'var(--bg-main)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              /* Normal View Mode */
              <>
                <div className="drawer-stat-row">
                  <span className="drawer-stat-label">Species</span>
                  <span className="drawer-stat-value">
                    {activeSectionData.cropKey.charAt(0).toUpperCase() + activeSectionData.cropKey.slice(1)}
                  </span>
                </div>

                <div className="drawer-stat-row">
                  <span className="drawer-stat-label">Section Health</span>
                  <span className={`drawer-stat-value health-text ${getSectionHealthColor(activeSectionData.health ?? (activeSectionData.id === 4 ? 41 : activeSectionData.baseHealth))}`}>
                    {activeSectionData.health ? `${(() => { const p = calculateBayPHI(activeSectionData, bayUpdateLogs, phiExpectations).phi; return p !== null ? p + '%' : '—'; })()}` : (activeSectionData.id === 4 ? '41% - Critical' : activeSectionData.id === 2 || activeSectionData.id === 7 ? '75% - Warning' : `${activeSectionData.baseHealth}% - Good`)}
                  </span>
                </div>

                <div className="drawer-stat-row">
                  <span className="drawer-stat-label">Plant Height</span>
                  <span className="drawer-stat-value">
                    {activeSectionData.plantHeight !== undefined && activeSectionData.plantHeight !== ''
                      ? `${activeSectionData.plantHeight} cm`
                      : 'Not measured'}
                  </span>
                </div>

                <div className="drawer-stat-row">
                  <span className="drawer-stat-label">Map Position</span>
                  <span className="drawer-stat-value" style={{ fontFamily: 'var(--font-mono)' }}>
                    X: {activeSectionData.x || 50}% • Y: {activeSectionData.y || 50}%
                  </span>
                </div>

                <div className="drawer-stat-row">
                  <span className="drawer-stat-label">Number of Leaves</span>
                  <span className="drawer-stat-value">
                    {activeSectionData.leafCount !== undefined && activeSectionData.leafCount !== ''
                      ? `${activeSectionData.leafCount} leaves`
                      : 'Not counted'}
                  </span>
                </div>

                <div className="drawer-stat-row">
                  <span className="drawer-stat-label">Fertilization Planned</span>
                  <span className="drawer-stat-value" style={{ color: 'var(--amber)', fontWeight: 600 }}>
                    {activeSectionData.fertPlanned || '20/09/2024 - Hi-Fos'}
                  </span>
                </div>

                {/* Parameters Grid with TDS Nutrients (Replaced EC) */}
                <div style={{ marginTop: '10px' }}>
                  <h4 style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px' }}>
                    Real-time Readings
                  </h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                      <span className="text-secondary">pH Level</span>
                      <span style={{ fontWeight: 700, color: 'var(--primary)' }}>{activeSectionSensors.ph}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                      <span className="text-secondary">TDS Nutrients</span>
                      <span style={{ fontWeight: 700, color: 'var(--blue)' }}>
                        {activeSectionSensors.tds || Math.round(activeSectionSensors.ec * 500)} ppm
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                      <span className="text-secondary">Water Level</span>
                      <span style={{ fontWeight: 700 }}>{activeSectionSensors.waterLevel}%</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                      <span className="text-secondary">Water Temp</span>
                      <span style={{ fontWeight: 700 }}>{activeSectionSensors.temperature}°C</span>
                    </div>
                  </div>
                </div>

                {/* Planting Info */}
                {activeSectionData.plantedDate && (
                  <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '14px', marginTop: '6px' }}>
                    <h4 style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                      Growing Schedule
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: 'var(--text-secondary)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Planted Date</span>
                        <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                          {new Date(activeSectionData.plantedDate).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Growth Stage</span>
                        <span style={{ fontWeight: 600, color: 'var(--primary)' }}>{activeSectionData.stage || 'Seedling'}</span>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
