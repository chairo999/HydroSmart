// Automatic Plant Health Index (PHI) calculation & configurable crop/stage expectations

export const DEFAULT_PHI_EXPECTATIONS = {
  lettuce: {
    Seedling: { heightGrowth: 3.0, leafGrowth: 3 },
    Vegetative: { heightGrowth: 6.5, leafGrowth: 6 },
    Flowering: { heightGrowth: 2.5, leafGrowth: 2 },
    'Harvest Ready': { heightGrowth: 1.0, leafGrowth: 1 }
  },
  pechay: {
    Seedling: { heightGrowth: 3.5, leafGrowth: 3 },
    Vegetative: { heightGrowth: 7.0, leafGrowth: 5 },
    Flowering: { heightGrowth: 2.5, leafGrowth: 2 },
    'Harvest Ready': { heightGrowth: 1.0, leafGrowth: 1 }
  },
  spinach: {
    Seedling: { heightGrowth: 2.5, leafGrowth: 4 },
    Vegetative: { heightGrowth: 5.5, leafGrowth: 7 },
    Flowering: { heightGrowth: 2.0, leafGrowth: 2 },
    'Harvest Ready': { heightGrowth: 1.0, leafGrowth: 1 }
  },
  basil: {
    Seedling: { heightGrowth: 2.5, leafGrowth: 4 },
    Vegetative: { heightGrowth: 5.5, leafGrowth: 8 },
    Flowering: { heightGrowth: 3.0, leafGrowth: 3 },
    'Harvest Ready': { heightGrowth: 1.5, leafGrowth: 2 }
  }
};

export function getPHIClassification(phi) {
  if (phi === null || phi === undefined || Number.isNaN(phi)) {
    return {
      label: 'Insufficient Data',
      color: '#64748b',
      bg: 'rgba(100, 116, 139, 0.12)',
      border: 'rgba(100, 116, 139, 0.28)'
    };
  }
  if (phi >= 80) {
    return {
      label: 'Healthy',
      color: '#10b981',
      bg: 'rgba(16, 185, 129, 0.12)',
      border: 'rgba(16, 185, 129, 0.28)'
    };
  }
  if (phi >= 60) {
    return {
      label: 'Moderate',
      color: '#f59e0b',
      bg: 'rgba(245, 158, 11, 0.12)',
      border: 'rgba(245, 158, 11, 0.28)'
    };
  }
  return {
    label: 'Poor',
    color: '#ef4444',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(239, 68, 68, 0.28)'
  };
}

/**
 * Calculates the Automatic Plant Health Index (PHI) for a greenhouse bay
 * using its recorded measurement history.
 */
export function calculateBayPHI(bay, bayUpdateLogs = [], expectations = DEFAULT_PHI_EXPECTATIONS) {
  if (!bay) {
    return {
      phi: null,
      heightScore: null,
      leafScore: null,
      classification: getPHIClassification(null),
      previous: null,
      current: { plantHeight: 0, leafCount: 0, label: 'Current' },
      baseline: null,
      actualHeightGrowth: 0,
      actualLeafGrowth: 0,
      needsInspection: false,
      inspectionReason: ''
    };
  }
  const bayLogs = (bayUpdateLogs || [])
    .filter((log) => String(log.bayId) === String(bay.id))
    .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  if (bayLogs.length < 2) {
    return {
      phi: null,
      heightScore: null,
      leafScore: null,
      classification: getPHIClassification(null),
      previous: bayLogs[0] || null,
      current: bayLogs[0] || {
        plantHeight: Number(bay.plantHeight) || 0,
        leafCount: Number(bay.leafCount) || 0,
        label: 'Current'
      },
      baseline: bayLogs[0] || null,
      actualHeightGrowth: 0,
      actualLeafGrowth: 0,
      needsInspection: false,
      inspectionReason: ''
    };
  }

  const baseline = bayLogs[0];
  const previous = bayLogs[bayLogs.length - 2];
  const current = bayLogs[bayLogs.length - 1];

  const cropKey = (bay.cropKey || 'lettuce').toLowerCase();
  const stage = bay.stage || 'Vegetative';
  const cropConfig = expectations[cropKey] || DEFAULT_PHI_EXPECTATIONS.lettuce;
  const stageConfig = cropConfig[stage] || cropConfig.Vegetative || { heightGrowth: 5.0, leafGrowth: 5 };

  const elapsedMs = Math.max(0, new Date(current.timestamp) - new Date(previous.timestamp));
  const elapsedWeeks = Math.max(1, elapsedMs / (7 * 24 * 60 * 60 * 1000));

  const expectedHeight = (Number(stageConfig.heightGrowth) || 0) * elapsedWeeks;
  const expectedLeaves = (Number(stageConfig.leafGrowth) || 0) * elapsedWeeks;

  const actualHeightGrowth = Math.max(0, (Number(current.plantHeight) || 0) - (Number(previous.plantHeight) || 0));
  const actualLeafGrowth = Math.max(0, (Number(current.leafCount) || 0) - (Number(previous.leafCount) || 0));

  const heightScore = expectedHeight > 0
    ? Math.min(100, Math.round((actualHeightGrowth / expectedHeight) * 100))
    : 100;

  const leafScore = expectedLeaves > 0
    ? Math.min(100, Math.round((actualLeafGrowth / expectedLeaves) * 100))
    : 100;

  const phi = Math.min(100, Math.round((heightScore * 0.5) + (leafScore * 0.5)));

  // Check if measurements have been unchanged for multiple monitoring periods
  let needsInspection = false;
  let inspectionReason = '';
  if (bayLogs.length >= 3 && stage !== 'Harvest Ready') {
    const prev2 = bayLogs[bayLogs.length - 3];
    const noGrowthLast = actualHeightGrowth === 0 && actualLeafGrowth === 0;
    const noGrowthPrev =
      (Number(previous.plantHeight) || 0) - (Number(prev2.plantHeight) || 0) <= 0 &&
      (Number(previous.leafCount) || 0) - (Number(prev2.leafCount) || 0) <= 0;
    if (noGrowthLast && noGrowthPrev) {
      needsInspection = true;
      inspectionReason = 'Measurements unchanged across multiple updates — inspect plant.';
    }
  }

  return {
    phi,
    heightScore,
    leafScore,
    classification: getPHIClassification(phi),
    previous,
    current,
    baseline,
    actualHeightGrowth: +actualHeightGrowth.toFixed(1),
    actualLeafGrowth,
    expectedHeight: +expectedHeight.toFixed(1),
    expectedLeaves: Math.round(expectedLeaves),
    needsInspection,
    inspectionReason
  };
}
