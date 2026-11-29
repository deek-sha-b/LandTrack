import React, { useState, useEffect, useMemo } from 'react';

const API_BASE = 'http://localhost:5000/api';

// Puttur Taluk Baseline Village Guidance Values (₹/m²)
const PUTTUR_VILLAGE_DEFAULT_RATES = {
  'puttur': 2500,
  'puttur (rural)': 1800,
  'kabaka': 1800,
  'nekkilady': 1600,
  'uppinangady': 1700,
  'narimogaru': 1500,
  'bannur': 1500,
  'kemminje': 1600,
  'aryapu': 1400,
  'mudoor': 1200,
  'mundoor': 1200,
  'bajathuru': 1100,
  'perabe': 1100,
  'badagannur': 1100,
  'nettanige mudnoor': 1000,
  'olapady': 1000,
  'keyyur': 1100,
  'panaje': 1000,
  'paduvanoor': 1000
};

const DEFAULT_MARKET_RATE = 1200.0;
const DEFAULT_MULTIPLICATION_FACTOR = 1.5;
const DEFAULT_SOLATIUM_PERCENTAGE = 100.0;

function getVillageRate(villageName) {
  if (!villageName) return DEFAULT_MARKET_RATE;
  const vLower = String(villageName).trim().toLowerCase();
  for (const [key, rate] of Object.entries(PUTTUR_VILLAGE_DEFAULT_RATES)) {
    if (vLower.includes(key)) return rate;
  }
  return DEFAULT_MARKET_RATE;
}

export default function CompensationEstimation({ onNavigateToMap }) {
  // Default to hissas schedule if hissas exist
  const [activeLevel, setActiveLevel] = useState('hissas'); // 'hissas' | 'parcels'
  const [roadInfo, setRoadInfo] = useState(null);
  const [parcels, setParcels] = useState([]);
  const [hissas, setHissas] = useState([]);
  const [filterImpact, setFilterImpact] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortKey, setSortKey] = useState('compensation_desc');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(15);
  const [expandedRow, setExpandedRow] = useState(null);

  // Global batch controls
  const [batchMarketRate, setBatchMarketRate] = useState('');
  const [batchMultFactor, setBatchMultFactor] = useState('');
  const [batchSolatiumPct, setBatchSolatiumPct] = useState('');
  const [saveStatus, setSaveStatus] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  // Load affected parcels and hissa records from localStorage
  useEffect(() => {
    const loadFromStorage = () => {
      try {
        const stored = localStorage.getItem('landtrack_affected_parcels');
        if (stored) {
          const parsed = JSON.parse(stored);
          setRoadInfo({
            roadName: parsed.roadName || 'Selected Road',
            roadRef: parsed.roadRef || '',
            width: parsed.width || 30,
            calculatedAt: parsed.updatedAt || new Date().toISOString()
          });

          // 1. DEDUPLICATE & FILTER AFFECTED HISSAS
          // Only calculate compensation for genuinely affected hissas (affected_area > 0)
          // Strictly use the actual affected area of that Hissa, never the complete survey or parent area!
          const rawHissas = parsed.hissas || [];
          const seenHissaKeys = new Set();
          const uniqueAffectedHissas = [];

          for (const h of rawHissas) {
            const hNo = String(h.hissa_number || h.hissa_no || '').trim();
            const sNo = String(h.survey_number || h.survey_no || '').trim();
            const pId = String(h.id || h.fid || '').trim();
            const uniqueKey = hNo ? `${sNo}_${hNo}` : `${pId}_${sNo}`;

            if (seenHissaKeys.has(uniqueKey)) continue;
            seenHissaKeys.add(uniqueKey);

            // Extract ACTUAL affected area in square metres
            const affAreaRaw = Number(h.affected_area != null ? h.affected_area : h.affected_land_area);
            const affArea = (!isNaN(affAreaRaw) && affAreaRaw > 0) ? Math.round(affAreaRaw * 100) / 100 : 0;

            // Only include affected hissas (affected_area > 0)
            if (affArea <= 0) continue;

            const totAreaRaw = Number(h.total_area != null ? h.total_area : (h.area_sqm != null ? h.area_sqm : affArea));
            const totArea = (!isNaN(totAreaRaw) && totAreaRaw > 0) ? Math.round(totAreaRaw * 100) / 100 : affArea;
            const validAffArea = Math.min(affArea, totArea);

            uniqueAffectedHissas.push({
              ...h,
              affected_area: validAffArea,
              total_area: totArea
            });
          }

          const initHissas = uniqueAffectedHissas.map((h, idx) => {
            const village = h.village || h.village_name || 'Puttur';
            const defaultRate = getVillageRate(village);
            const mRate = h.market_rate != null ? Number(h.market_rate) : defaultRate;
            const mult = h.multiplication_factor != null ? Number(h.multiplication_factor) : DEFAULT_MULTIPLICATION_FACTOR;
            const solPct = h.solatium_percentage != null ? Number(h.solatium_percentage) : DEFAULT_SOLATIUM_PERCENTAGE;
            const assetVal = h.asset_value != null ? Number(h.asset_value) : 0;
            const addlAmt = h.additional_amount != null ? Number(h.additional_amount) : 0;
            const affArea = h.affected_area;

            // Step 1: Land Market Value = Actual Affected Area (m²) × Guidance Market Rate (₹/m²)
            const landVal = Math.round(affArea * mRate);
            // Step 2: Base Compensation = (Land Value × Multiplication Factor) + Asset Value
            const baseComp = Math.round((landVal * mult) + assetVal);
            // Step 3: Solatium = Base Compensation × Solatium Percentage
            const solatium = Math.round(baseComp * (solPct / 100.0));
            // Step 4: Estimated Compensation = Base Compensation + Solatium + Applicable Additional Amount
            const estComp = Math.round(baseComp + solatium + addlAmt);

            return {
              ...h,
              id: h.id || `HISSA-${h.survey_number}_${h.hissa_number}_${idx}`,
              village: village,
              market_rate: mRate,
              multiplication_factor: mult,
              solatium_percentage: solPct,
              asset_value: assetVal,
              additional_amount: addlAmt,
              land_value: landVal,
              base_compensation: baseComp,
              solatium: solatium,
              estimated_compensation: estComp
            };
          });
          setHissas(initHissas);

          // 2. DEDUPLICATE & FILTER AFFECTED PARCELS (Parent level)
          const rawParcels = parsed.parcels || [];
          const seenParcelKeys = new Set();
          const uniqueAffectedParcels = [];

          for (const p of rawParcels) {
            const pId = String(p.id || p.parcel_id || p.fid || '').trim();
            const sNo = String(p.survey_number || p.survey_no || '').trim();
            const uniqueKey = pId || sNo;

            if (seenParcelKeys.has(uniqueKey)) continue;
            seenParcelKeys.add(uniqueKey);

            const affAreaRaw = Number(p.affected_area != null ? p.affected_area : p.affected_land_area);
            const affArea = (!isNaN(affAreaRaw) && affAreaRaw > 0) ? Math.round(affAreaRaw * 100) / 100 : 0;

            if (affArea <= 0) continue;

            const totAreaRaw = Number(p.total_area != null ? p.total_area : (p.area_sqm != null ? p.area_sqm : affArea));
            const totArea = (!isNaN(totAreaRaw) && totAreaRaw > 0) ? Math.round(totAreaRaw * 100) / 100 : affArea;
            const validAffArea = Math.min(affArea, totArea);

            uniqueAffectedParcels.push({
              ...p,
              affected_area: validAffArea,
              total_area: totArea
            });
          }

          const initParcels = uniqueAffectedParcels.map((p, idx) => {
            const village = p.village || p.village_name || 'Puttur';
            const defaultRate = getVillageRate(village);
            const mRate = p.market_rate != null ? Number(p.market_rate) : defaultRate;
            const mult = p.multiplication_factor != null ? Number(p.multiplication_factor) : DEFAULT_MULTIPLICATION_FACTOR;
            const solPct = p.solatium_percentage != null ? Number(p.solatium_percentage) : DEFAULT_SOLATIUM_PERCENTAGE;
            const assetVal = p.asset_value != null ? Number(p.asset_value) : 0;
            const addlAmt = p.additional_amount != null ? Number(p.additional_amount) : 0;
            const affArea = p.affected_area;

            const landVal = Math.round(affArea * mRate);
            const baseComp = Math.round((landVal * mult) + assetVal);
            const solatium = Math.round(baseComp * (solPct / 100.0));
            const estComp = Math.round(baseComp + solatium + addlAmt);

            return {
              ...p,
              id: p.id || p.parcel_id || p.fid || `PARCEL-${idx + 1}`,
              village: village,
              market_rate: mRate,
              multiplication_factor: mult,
              solatium_percentage: solPct,
              asset_value: assetVal,
              additional_amount: addlAmt,
              land_value: landVal,
              base_compensation: baseComp,
              solatium: solatium,
              estimated_compensation: estComp
            };
          });
          setParcels(initParcels);

          // If hissas exist, prioritize hissa schedule; otherwise fallback to parcels
          if (initHissas.length > 0) {
            setActiveLevel('hissas');
          } else {
            setActiveLevel('parcels');
          }
        }
      } catch (err) {
        console.error('Error loading affected parcels for compensation:', err);
      }
    };

    loadFromStorage();
    window.addEventListener('storage', loadFromStorage);
    return () => window.removeEventListener('storage', loadFromStorage);
  }, []);

  // Update a single parcel or hissa calculation
  const handleFieldChange = (id, field, value) => {
    const listSetter = activeLevel === 'parcels' ? setParcels : setHissas;
    listSetter(prevList => {
      return prevList.map(item => {
        if (item.id !== id) return item;

        const updated = { ...item };
        const numVal = Math.max(0, parseFloat(value) || 0);
        updated[field] = numVal;

        // Recalculate 4-step RFCTLARR strictly based on actual affected area in square metres
        const affArea = Number(updated.affected_area) || 0;
        const mRate = Number(updated.market_rate) || 0;
        const mult = Number(updated.multiplication_factor) || DEFAULT_MULTIPLICATION_FACTOR;
        const solPct = updated.solatium_percentage != null ? Number(updated.solatium_percentage) : DEFAULT_SOLATIUM_PERCENTAGE;
        const assetVal = Number(updated.asset_value) || 0;
        const addlAmt = Number(updated.additional_amount) || 0;

        // Step 1: Land Market Value = Actual Affected Area (m²) × Market Rate (₹/m²)
        const landVal = Math.round(affArea * mRate);
        // Step 2: Base Compensation = (Land Value × Multiplication Factor) + Asset Value
        const baseComp = Math.round((landVal * mult) + assetVal);
        // Step 3: Solatium = Base Compensation × Solatium Percentage
        const solatium = Math.round(baseComp * (solPct / 100.0));
        // Step 4: Estimated Compensation = Base Compensation + Solatium + Applicable Additional Amount
        const estComp = Math.round(baseComp + solatium + addlAmt);

        updated.land_value = landVal;
        updated.base_compensation = baseComp;
        updated.solatium = solatium;
        updated.estimated_compensation = estComp;

        return updated;
      });
    });
  };

  // Apply Uniform Market Rate to all rows in active table
  const applyBatchMarketRate = () => {
    const rate = parseFloat(batchMarketRate);
    if (isNaN(rate) || rate <= 0) return;

    const listSetter = activeLevel === 'parcels' ? setParcels : setHissas;
    listSetter(prevList => {
      return prevList.map(item => {
        const affArea = Number(item.affected_area) || 0;
        const mult = Number(item.multiplication_factor) || DEFAULT_MULTIPLICATION_FACTOR;
        const solPct = item.solatium_percentage != null ? Number(item.solatium_percentage) : DEFAULT_SOLATIUM_PERCENTAGE;
        const assetVal = Number(item.asset_value) || 0;
        const addlAmt = Number(item.additional_amount) || 0;

        const landVal = Math.round(affArea * rate);
        const baseComp = Math.round((landVal * mult) + assetVal);
        const solatium = Math.round(baseComp * (solPct / 100.0));
        const estComp = Math.round(baseComp + solatium + addlAmt);

        return {
          ...item,
          market_rate: rate,
          land_value: landVal,
          base_compensation: baseComp,
          solatium: solatium,
          estimated_compensation: estComp
        };
      });
    });
    setBatchMarketRate('');
  };

  // Apply Uniform Multiplication Factor to all rows in active table
  const applyBatchMultFactor = () => {
    const mult = parseFloat(batchMultFactor);
    if (isNaN(mult) || mult < 1.0) return;

    const listSetter = activeLevel === 'parcels' ? setParcels : setHissas;
    listSetter(prevList => {
      return prevList.map(item => {
        const affArea = Number(item.affected_area) || 0;
        const mRate = Number(item.market_rate) || 0;
        const solPct = item.solatium_percentage != null ? Number(item.solatium_percentage) : DEFAULT_SOLATIUM_PERCENTAGE;
        const assetVal = Number(item.asset_value) || 0;
        const addlAmt = Number(item.additional_amount) || 0;

        const landVal = Math.round(affArea * mRate);
        const baseComp = Math.round((landVal * mult) + assetVal);
        const solatium = Math.round(baseComp * (solPct / 100.0));
        const estComp = Math.round(baseComp + solatium + addlAmt);

        return {
          ...item,
          multiplication_factor: mult,
          land_value: landVal,
          base_compensation: baseComp,
          solatium: solatium,
          estimated_compensation: estComp
        };
      });
    });
    setBatchMultFactor('');
  };

  // Apply Uniform Solatium Percentage to all rows in active table
  const applyBatchSolatiumPct = () => {
    const solPct = parseFloat(batchSolatiumPct);
    if (isNaN(solPct) || solPct < 0) return;

    const listSetter = activeLevel === 'parcels' ? setParcels : setHissas;
    listSetter(prevList => {
      return prevList.map(item => {
        const affArea = Number(item.affected_area) || 0;
        const mRate = Number(item.market_rate) || 0;
        const mult = Number(item.multiplication_factor) || DEFAULT_MULTIPLICATION_FACTOR;
        const assetVal = Number(item.asset_value) || 0;
        const addlAmt = Number(item.additional_amount) || 0;

        const landVal = Math.round(affArea * mRate);
        const baseComp = Math.round((landVal * mult) + assetVal);
        const solatium = Math.round(baseComp * (solPct / 100.0));
        const estComp = Math.round(baseComp + solatium + addlAmt);

        return {
          ...item,
          solatium_percentage: solPct,
          land_value: landVal,
          base_compensation: baseComp,
          solatium: solatium,
          estimated_compensation: estComp
        };
      });
    });
    setBatchSolatiumPct('');
  };

  // Reset to Baseline Guidance Rates (Puttur Taluk Government rates)
  const resetToGuidanceRates = () => {
    const listSetter = activeLevel === 'parcels' ? setParcels : setHissas;
    listSetter(prevList => {
      return prevList.map(item => {
        const defaultRate = getVillageRate(item.village);
        const mult = DEFAULT_MULTIPLICATION_FACTOR;
        const solPct = DEFAULT_SOLATIUM_PERCENTAGE;
        const assetVal = 0;
        const addlAmt = 0;
        const affArea = Number(item.affected_area) || 0;

        const landVal = Math.round(affArea * defaultRate);
        const baseComp = Math.round((landVal * mult) + assetVal);
        const solatium = Math.round(baseComp * (solPct / 100.0));
        const estComp = Math.round(baseComp + solatium + addlAmt);

        return {
          ...item,
          market_rate: defaultRate,
          multiplication_factor: mult,
          solatium_percentage: solPct,
          asset_value: assetVal,
          additional_amount: addlAmt,
          land_value: landVal,
          base_compensation: baseComp,
          solatium: solatium,
          estimated_compensation: estComp
        };
      });
    });
  };

  // Persist Current Compensation Records to Database
  const handleSaveToDatabase = async () => {
    const currentList = activeLevel === 'parcels' ? parcels : hissas;
    if (currentList.length === 0) return;

    setIsSaving(true);
    try {
      const response = await fetch(`${API_BASE}/compensation/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          records: currentList,
          road_name: roadInfo?.roadName || 'Highway Alignment',
          road_ref: roadInfo?.roadRef || '',
          corridor_width: roadInfo?.width || 30
        })
      });

      const data = await response.json();
      if (response.ok && data.success) {
        setSaveStatus({ success: true, message: `Successfully persisted ${data.count} compensation records to database.` });
      } else {
        setSaveStatus({ success: false, message: data.error || 'Failed to persist records to database.' });
      }
    } catch (err) {
      setSaveStatus({ success: false, message: `Database error: ${err.message}` });
    } finally {
      setIsSaving(false);
      setTimeout(() => setSaveStatus(null), 6000);
    }
  };

  // Active dataset: Hissas or Survey Parcels
  const activeDataset = activeLevel === 'parcels' ? parcels : hissas;

  // Filter & Search
  const filteredData = useMemo(() => {
    return activeDataset.filter(item => {
      // Impact status filter
      if (filterImpact === 'Partial' && item.impact_type !== 'Partial Impact') return false;
      if (filterImpact === 'Full' && item.impact_type !== 'Full Impact') return false;

      // Text search (survey no, hissa no, village, owner name)
      if (searchTerm.trim() !== '') {
        const query = searchTerm.toLowerCase();
        const sNo = String(item.survey_number || '').toLowerCase();
        const hNo = String(item.hissa_number || '').toLowerCase();
        const vill = String(item.village || '').toLowerCase();
        const owner = String(item.owner_name || '').toLowerCase();
        if (!sNo.includes(query) && !hNo.includes(query) && !vill.includes(query) && !owner.includes(query)) {
          return false;
        }
      }
      return true;
    }).sort((a, b) => {
      if (sortKey === 'compensation_desc') return (b.estimated_compensation || 0) - (a.estimated_compensation || 0);
      if (sortKey === 'compensation_asc') return (a.estimated_compensation || 0) - (b.estimated_compensation || 0);
      if (sortKey === 'area_desc') return (Number(b.affected_area) || 0) - (Number(a.affected_area) || 0);
      if (sortKey === 'survey_asc') return String(a.survey_number).localeCompare(String(b.survey_number), undefined, { numeric: true });
      return 0;
    });
  }, [activeDataset, filterImpact, searchTerm, sortKey]);

  // Pagination
  const totalPages = Math.ceil(filteredData.length / pageSize) || 1;
  const paginatedData = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredData.slice(start, start + pageSize);
  }, [filteredData, page, pageSize]);

  // Executive Dashboard Summary Metrics: Verified to prevent duplicate area aggregation
  const summaryMetrics = useMemo(() => {
    if (activeDataset.length === 0) {
      return {
        totalParcels: 0,
        totalAffectedArea: 0,
        totalLandValue: 0,
        totalBaseComp: 0,
        totalSolatium: 0,
        totalEstimatedCompensation: 0,
        highestCompensation: 0,
        highestParcelName: '—',
        averageCompensation: 0
      };
    }

    let totArea = 0;
    let totLandVal = 0;
    let totBaseComp = 0;
    let totSol = 0;
    let totEstComp = 0;
    let maxComp = 0;
    let maxParcelName = '—';

    for (const item of activeDataset) {
      const a = Number(item.affected_area) || 0;
      const lv = Number(item.land_value) || 0;
      const bc = Number(item.base_compensation) || 0;
      const sol = Number(item.solatium) || 0;
      const ec = Number(item.estimated_compensation) || 0;

      totArea += a;
      totLandVal += lv;
      totBaseComp += bc;
      totSol += sol;
      totEstComp += ec;

      if (ec > maxComp) {
        maxComp = ec;
        maxParcelName = item.hissa_number
          ? `Survey ${item.survey_number} (Hissa ${item.hissa_number})`
          : `Survey ${item.survey_number || item.id}`;
      }
    }

    const avgComp = activeDataset.length > 0 ? Math.round(totEstComp / activeDataset.length) : 0;

    return {
      totalParcels: activeDataset.length,
      totalAffectedArea: Math.round(totArea * 100) / 100,
      totalLandValue: totLandVal,
      totalBaseComp: totBaseComp,
      totalSolatium: totSol,
      totalEstimatedCompensation: totEstComp,
      highestCompensation: maxComp,
      highestParcelName: maxParcelName,
      averageCompensation: avgComp
    };
  }, [activeDataset]);

  return (
    <div className="portal-container" style={{ paddingTop: '20px', paddingBottom: '50px' }}>
      {/* Page Title & Context Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '18px', flexWrap: 'wrap', gap: '14px' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
            <span style={{ backgroundColor: '#0284c7', color: '#fff', fontSize: '10.5px', fontWeight: 800, padding: '2px 8px', borderRadius: '4px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              RFCTLARR 2013 Statutory Valuation
            </span>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
              Puttur Taluk, Karnataka
            </span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 800, color: 'var(--gov-navy)', margin: '0 0 6px 0' }}>
            Hissa-Wise Compensation Calculation
          </h1>
          <div style={{ fontSize: '13px', color: '#475569' }}>
            Selected Alignment: <strong style={{ color: '#0f172a' }}>{roadInfo?.roadName || 'Pending Selection'}</strong>
            {roadInfo?.roadRef && <span style={{ marginLeft: '6px', color: '#0284c7', fontWeight: 700 }}>({roadInfo.roadRef})</span>}
            <span style={{ margin: '0 8px', color: '#cbd5e1' }}>&bull;</span>
            Acquisition Corridor Width: <strong>{roadInfo?.width || 30} metres</strong>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="gov-btn"
            style={{ backgroundColor: '#0284c7', color: '#fff', padding: '8px 16px', fontSize: '12.5px', fontWeight: 700, borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            onClick={onNavigateToMap}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>
            Interactive Map
          </button>
          <button
            type="button"
            className="gov-btn"
            style={{ backgroundColor: '#059669', color: '#fff', padding: '8px 16px', fontSize: '12.5px', fontWeight: 700, borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            onClick={handleSaveToDatabase}
            disabled={isSaving || activeDataset.length === 0}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
            {isSaving ? 'Persisting...' : 'Save to Database'}
          </button>
          <button
            type="button"
            className="gov-btn gov-btn-secondary"
            style={{ padding: '8px 16px', fontSize: '12.5px', fontWeight: 700, borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            onClick={() => window.print()}
            disabled={activeDataset.length === 0}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            Print Schedule
          </button>
        </div>
      </div>

      {/* Save Status Notification */}
      {saveStatus && (
        <div style={{
          padding: '10px 14px',
          borderRadius: '6px',
          marginBottom: '16px',
          fontSize: '13px',
          fontWeight: 600,
          backgroundColor: saveStatus.success ? '#ecfdf5' : '#fef2f2',
          color: saveStatus.success ? '#047857' : '#b91c1c',
          border: `1px solid ${saveStatus.success ? '#a7f3d0' : '#fecaca'}`,
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <span>{saveStatus.success ? '✓' : '⚠️'}</span>
          <span>{saveStatus.message}</span>
        </div>
      )}

      {/* Statutory Legal Disclaimer Notice */}
      <div style={{
        padding: '12px 16px',
        backgroundColor: '#f8fafc',
        borderLeft: '4px solid #0284c7',
        border: '1px solid #e2e8f0',
        borderRadius: '6px',
        fontSize: '12px',
        color: '#475569',
        marginBottom: '20px',
        lineHeight: '1.6'
      }}>
        <strong>Statutory Valuation Methodology (RFCTLARR Act 2013 &amp; Karnataka Rules):</strong>
        <div style={{ marginTop: '4px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
          <div><strong>Step 1:</strong> Land Value = Actual Affected Area (m²) &times; Market Rate (₹/m²)</div>
          <div><strong>Step 2:</strong> Base Comp. = (Land Value &times; Mult. Factor) + Asset Value</div>
          <div><strong>Step 3:</strong> Solatium = Base Comp. &times; Solatium % (Default 100%)</div>
          <div><strong>Step 4:</strong> Total Award = Base Comp. + Solatium + Addl. Amount</div>
        </div>
        <div style={{ marginTop: '6px', fontSize: '11px', color: '#0369a1', fontStyle: 'italic' }}>
          * Calculated strictly on the actual severed portion in square metres for each individual Hissa subdivision. Parent parcel areas and unaffected holdings are completely excluded to prevent inflated or duplicate awards.
        </div>
      </div>

      {/* Level Selection Tabs: Primary Hissa Subdivisions vs Survey Parcels */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
        <button
          type="button"
          onClick={() => { setActiveLevel('hissas'); setPage(1); setExpandedRow(null); }}
          style={{
            padding: '8px 18px',
            fontSize: '13px',
            fontWeight: 700,
            borderRadius: '6px',
            cursor: 'pointer',
            border: activeLevel === 'hissas' ? '1px solid #059669' : '1px solid #cbd5e1',
            backgroundColor: activeLevel === 'hissas' ? '#059669' : '#fff',
            color: activeLevel === 'hissas' ? '#fff' : '#475569',
            boxShadow: activeLevel === 'hissas' ? '0 2px 4px rgba(5, 150, 105, 0.25)' : 'none'
          }}
        >
          Individual Hissa Subdivisions Schedule ({hissas.length} Affected)
        </button>

        <button
          type="button"
          onClick={() => { setActiveLevel('parcels'); setPage(1); setExpandedRow(null); }}
          style={{
            padding: '8px 18px',
            fontSize: '13px',
            fontWeight: 700,
            borderRadius: '6px',
            cursor: 'pointer',
            border: activeLevel === 'parcels' ? '1px solid #0284c7' : '1px solid #cbd5e1',
            backgroundColor: activeLevel === 'parcels' ? '#0284c7' : '#fff',
            color: activeLevel === 'parcels' ? '#fff' : '#475569',
            boxShadow: activeLevel === 'parcels' ? '0 2px 4px rgba(2, 132, 199, 0.25)' : 'none'
          }}
        >
          Primary Survey Parcels Schedule ({parcels.length} Affected)
        </button>
      </div>

      {/* =======================================================
          SECTION: SEPARATE COMBINED TOTAL FOR ALL AFFECTED HISSAS
          ======================================================= */}
      <div className="grid-6 report-summary-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '14px',
        marginBottom: '24px'
      }}>
        {/* Card 1: Total Affected Hissas */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #0284c7' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            {activeLevel === 'hissas' ? 'Affected Hissas' : 'Affected Parcels'}
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>
            {summaryMetrics.totalParcels > 0 ? summaryMetrics.totalParcels : '--'}
          </div>
          <div style={{ fontSize: '11px', color: '#0284c7', marginTop: '2px', fontWeight: 600 }}>
            {activeLevel === 'hissas' ? 'Sub-Cadastral Units' : 'Cadastral Boundaries'}
          </div>
        </div>

        {/* Card 2: Total Affected Area in m² */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #0284c7' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Combined Affected Area
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f172a' }}>
            {summaryMetrics.totalAffectedArea > 0 ? `${summaryMetrics.totalAffectedArea.toLocaleString('en-IN')} m²` : '-- m²'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
            {summaryMetrics.totalAffectedArea > 0 ? `${(summaryMetrics.totalAffectedArea / 4046.86).toFixed(3)} Acres` : '-- Ac'}
          </div>
        </div>

        {/* Card 3: Total Land Market Value */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #0d9488' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Combined Land Value
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f766e' }}>
            {summaryMetrics.totalLandValue > 0 ? `₹ ${summaryMetrics.totalLandValue.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
            Base Land Market Value
          </div>
        </div>

        {/* Card 4: Combined Total Solatium Award */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #6366f1' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Combined Solatium Award
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#4338ca' }}>
            {summaryMetrics.totalSolatium > 0 ? `₹ ${summaryMetrics.totalSolatium.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '11px', color: '#6366f1', marginTop: '2px', fontWeight: 600 }}>
            Statutory Solatium
          </div>
        </div>

        {/* Card 5: Separate Combined Total for All Affected Hissa Parcels */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #16a34a', backgroundColor: '#f0fdf4' }}>
          <div style={{ fontSize: '11px', fontWeight: 800, color: '#166534', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Combined Total Award
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#15803d' }}>
            {summaryMetrics.totalEstimatedCompensation > 0 ? `₹ ${summaryMetrics.totalEstimatedCompensation.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '11px', color: '#166534', marginTop: '2px', fontWeight: 700 }}>
            Total for All Affected Hissas
          </div>
        </div>

        {/* Card 6: Average Per Parcel */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #b45309' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Average Award
          </div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#b45309' }}>
            {summaryMetrics.averageCompensation > 0 ? `₹ ${summaryMetrics.averageCompensation.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '10.5px', color: '#78350f', marginTop: '2px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={summaryMetrics.highestParcelName}>
            Highest: {summaryMetrics.highestParcelName}
          </div>
        </div>
      </div>

      {/* =======================================================
          SECTION: BATCH PARAMETER CONFIGURATION CONTROLS
          ======================================================= */}
      <div className="gov-card" style={{ padding: '14px 18px', marginBottom: '20px', backgroundColor: '#ffffff' }}>
        <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--gov-navy)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '10px' }}>
          Valuation Parameter Configuration (Editable Competent Officer Controls)
        </div>

        <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
          {/* Batch Market Rate */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155' }}>Uniform Market Rate:</span>
            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
              <span style={{ position: 'absolute', left: '8px', color: '#64748b', fontSize: '12px' }}>₹</span>
              <input
                type="number"
                placeholder="1,200"
                value={batchMarketRate}
                onChange={(e) => setBatchMarketRate(e.target.value)}
                style={{ width: '105px', padding: '5px 8px 5px 20px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px' }}
              />
            </div>
            <button
              type="button"
              className="gov-btn"
              style={{ padding: '5px 10px', fontSize: '11.5px', fontWeight: 700, backgroundColor: '#0284c7', color: '#fff', borderRadius: '4px' }}
              onClick={applyBatchMarketRate}
            >
              Apply
            </button>
          </div>

          <div style={{ width: '1px', height: '24px', backgroundColor: '#e2e8f0' }} />

          {/* Batch Multiplication Factor */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155' }}>Multiplier:</span>
            <input
              type="number"
              step="0.1"
              placeholder="1.5"
              value={batchMultFactor}
              onChange={(e) => setBatchMultFactor(e.target.value)}
              style={{ width: '60px', padding: '5px 8px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px' }}
            />
            <button
              type="button"
              className="gov-btn"
              style={{ padding: '5px 10px', fontSize: '11.5px', fontWeight: 700, backgroundColor: '#0284c7', color: '#fff', borderRadius: '4px' }}
              onClick={applyBatchMultFactor}
            >
              Apply
            </button>
          </div>

          <div style={{ width: '1px', height: '24px', backgroundColor: '#e2e8f0' }} />

          {/* Batch Solatium Percentage */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155' }}>Solatium %:</span>
            <input
              type="number"
              step="5"
              placeholder="100"
              value={batchSolatiumPct}
              onChange={(e) => setBatchSolatiumPct(e.target.value)}
              style={{ width: '60px', padding: '5px 8px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px' }}
            />
            <button
              type="button"
              className="gov-btn"
              style={{ padding: '5px 10px', fontSize: '11.5px', fontWeight: 700, backgroundColor: '#0284c7', color: '#fff', borderRadius: '4px' }}
              onClick={applyBatchSolatiumPct}
            >
              Apply
            </button>
          </div>

          <div style={{ width: '1px', height: '24px', backgroundColor: '#e2e8f0' }} />

          {/* Reset to Government Guidance Values */}
          <button
            type="button"
            className="gov-btn gov-btn-secondary"
            style={{ padding: '5px 12px', fontSize: '11.5px', fontWeight: 700, borderRadius: '4px' }}
            onClick={resetToGuidanceRates}
            title="Reset market rates to Puttur Taluk village guidance values (Puttur: ₹2500, Kabaka: ₹1800, Mundoor: ₹1200, etc.)"
          >
            Reset to Puttur Village Guidance Values
          </button>
        </div>
      </div>

      {/* =======================================================
          SECTION: PARCEL-WISE RESULTS TABLE & DETAILED BREAKDOWN
          ======================================================= */}
      <div className="gov-card" style={{ padding: '18px', backgroundColor: '#ffffff' }}>
        {/* Table Filters & Search */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            {/* Search Box */}
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                placeholder="Search Survey / Hissa / Owner / Village..."
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setPage(1); }}
                style={{ width: '260px', padding: '6px 10px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px' }}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  style={{ position: 'absolute', right: '6px', top: '6px', border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}
                >
                  &times;
                </button>
              )}
            </div>

            {/* Impact Filter */}
            <select
              value={filterImpact}
              onChange={(e) => { setFilterImpact(e.target.value); setPage(1); }}
              style={{ padding: '6px 10px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px', backgroundColor: '#fff' }}
            >
              <option value="All">All Impact Types ({activeDataset.length})</option>
              <option value="Partial">Partial Impact Only</option>
              <option value="Full">Full Impact Only</option>
            </select>

            {/* Sort Key */}
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value)}
              style={{ padding: '6px 10px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px', backgroundColor: '#fff' }}
            >
              <option value="compensation_desc">Sort: Compensation (High to Low)</option>
              <option value="compensation_asc">Sort: Compensation (Low to High)</option>
              <option value="area_desc">Sort: Affected Area (High to Low)</option>
              <option value="survey_asc">Sort: Survey Number (Ascending)</option>
            </select>
          </div>

          <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            Showing {filteredData.length > 0 ? (page - 1) * pageSize + 1 : 0} &ndash; {Math.min(page * pageSize, filteredData.length)} of {filteredData.length} entries
          </div>
        </div>

        {/* Results Table */}
        <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '6px' }}>
          <table className="gov-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                <th style={{ padding: '10px 8px', textAlign: 'center', width: '35px' }}>Sl.</th>
                <th style={{ padding: '10px 8px' }}>Survey No.</th>
                {activeLevel === 'hissas' && <th style={{ padding: '10px 8px' }}>Hissa No.</th>}
                {activeLevel === 'hissas' && <th style={{ padding: '10px 8px' }}>Owner Name</th>}
                <th style={{ padding: '10px 8px' }}>Village</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Total Area (m²)</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', backgroundColor: '#fff7ed', color: '#c2410c', fontWeight: 800 }}>
                  Actual Affected Area (m²) *
                </th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Affected %</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', minWidth: '95px' }}>Market Rate (₹/m²) *</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Land Value (₹)</th>
                <th style={{ padding: '10px 8px', textAlign: 'center', width: '60px' }}>Mult. *</th>
                <th style={{ padding: '10px 8px', textAlign: 'center', width: '65px' }}>Sol. % *</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', minWidth: '85px' }}>Asset (₹) *</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', minWidth: '85px' }}>Addl. (₹) *</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Solatium (₹)</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', backgroundColor: '#f0fdf4', color: '#166534', fontWeight: 800 }}>
                  Estimated Comp. (₹)
                </th>
                <th style={{ padding: '10px 8px', textAlign: 'center', width: '65px' }}>Details</th>
              </tr>
            </thead>
            <tbody>
              {paginatedData.length > 0 ? (
                paginatedData.map((item, idx) => {
                  const sl = (page - 1) * pageSize + idx + 1;
                  const isFull = item.impact_type === 'Full Impact';
                  const sNo = item.survey_number && String(item.survey_number).trim() !== '0' ? item.survey_number : 'Not Available';
                  const hNo = item.hissa_number || item.hissa_no || '—';
                  const rawOwner = item.owner_name && item.owner_name !== 'None' ? item.owner_name : 'Private Owner';
                  const cleanOwner = String(rawOwner).replace(/\s+\d+$/, '').trim();
                  const isExpanded = expandedRow === item.id;

                  const affArea = Number(item.affected_area || 0);
                  const mRate = Number(item.market_rate || 0);
                  const mult = Number(item.multiplication_factor || DEFAULT_MULTIPLICATION_FACTOR);
                  const solPct = item.solatium_percentage != null ? Number(item.solatium_percentage) : DEFAULT_SOLATIUM_PERCENTAGE;
                  const assetVal = Number(item.asset_value || 0);
                  const addlAmt = Number(item.additional_amount || 0);
                  const landVal = Number(item.land_value || 0);
                  const baseComp = Number(item.base_compensation || 0);
                  const solatium = Number(item.solatium || 0);
                  const estComp = Number(item.estimated_compensation || 0);

                  return (
                    <React.Fragment key={item.id}>
                      <tr style={{
                        borderBottom: isExpanded ? 'none' : '1px solid #f1f5f9',
                        backgroundColor: isExpanded ? '#f8fafc' : (idx % 2 === 0 ? '#ffffff' : '#fafafa')
                      }}>
                        <td style={{ textAlign: 'center', color: '#64748b' }}>{sl}</td>
                        <td style={{ fontWeight: 700, color: '#0f172a' }}>{sNo}</td>
                        {activeLevel === 'hissas' && (
                          <td>
                            <span style={{
                              fontWeight: 700,
                              fontFamily: 'monospace',
                              color: '#0284c7',
                              backgroundColor: '#f0f9ff',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              border: '1px solid #bae6fd'
                            }}>
                              {hNo}
                            </span>
                          </td>
                        )}
                        {activeLevel === 'hissas' && (
                          <td style={{ fontWeight: 600, color: '#1e293b' }}>{cleanOwner}</td>
                        )}
                        <td>{item.village || 'Puttur'}</td>

                        {/* Total Area */}
                        <td style={{ textAlign: 'right', color: '#64748b' }}>
                          {Number(item.total_area || 0).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                        </td>

                        {/* ACTUAL Affected Area in m² */}
                        <td style={{ textAlign: 'right', fontWeight: 800, color: isFull ? '#b91c1c' : '#c2410c', backgroundColor: '#fff7ed' }}>
                          {affArea.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²
                        </td>

                        {/* Affected % */}
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>
                          {Number(item.affected_percentage || 0).toFixed(2)}%
                        </td>

                        {/* Editable Market Rate per m² */}
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                            <span style={{ fontSize: '11px', color: '#64748b', marginRight: '2px' }}>₹</span>
                            <input
                              type="number"
                              min="0"
                              step="50"
                              value={item.market_rate != null ? item.market_rate : ''}
                              onChange={(e) => handleFieldChange(item.id, 'market_rate', e.target.value)}
                              style={{
                                width: '75px',
                                textAlign: 'right',
                                padding: '3px 4px',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                color: '#0f172a',
                                border: '1px solid #cbd5e1',
                                borderRadius: '4px'
                              }}
                              title="Edit guidance market rate per square metre"
                            />
                          </div>
                        </td>

                        {/* Land Value = Affected Area × Market Rate */}
                        <td style={{ textAlign: 'right', fontWeight: 600, color: '#0f766e' }}>
                          ₹ {landVal.toLocaleString('en-IN')}
                        </td>

                        {/* Editable Multiplication Factor */}
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="number"
                            min="1.0"
                            max="2.5"
                            step="0.1"
                            value={item.multiplication_factor != null ? item.multiplication_factor : DEFAULT_MULTIPLICATION_FACTOR}
                            onChange={(e) => handleFieldChange(item.id, 'multiplication_factor', e.target.value)}
                            style={{
                              width: '46px',
                              textAlign: 'center',
                              padding: '3px 2px',
                              fontSize: '11.5px',
                              border: '1px solid #cbd5e1',
                              borderRadius: '4px'
                            }}
                            title="Multiplication factor (1.0 - 2.0 under RFCTLARR Act)"
                          />
                        </td>

                        {/* Editable Solatium Percentage */}
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="number"
                            min="0"
                            max="200"
                            step="5"
                            value={item.solatium_percentage != null ? item.solatium_percentage : DEFAULT_SOLATIUM_PERCENTAGE}
                            onChange={(e) => handleFieldChange(item.id, 'solatium_percentage', e.target.value)}
                            style={{
                              width: '46px',
                              textAlign: 'center',
                              padding: '3px 2px',
                              fontSize: '11.5px',
                              border: '1px solid #cbd5e1',
                              borderRadius: '4px'
                            }}
                            title="Solatium percentage (Default 100%)"
                          />
                        </td>

                        {/* Editable Asset Value */}
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                            <span style={{ fontSize: '11px', color: '#64748b', marginRight: '2px' }}>₹</span>
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={item.asset_value != null ? item.asset_value : 0}
                              onChange={(e) => handleFieldChange(item.id, 'asset_value', e.target.value)}
                              style={{
                                width: '65px',
                                textAlign: 'right',
                                padding: '3px 4px',
                                fontSize: '11.5px',
                                border: '1px solid #cbd5e1',
                                borderRadius: '4px'
                              }}
                              title="Asset value (trees, wells, structures)"
                            />
                          </div>
                        </td>

                        {/* Editable Additional Amount */}
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                            <span style={{ fontSize: '11px', color: '#64748b', marginRight: '2px' }}>₹</span>
                            <input
                              type="number"
                              min="0"
                              step="1000"
                              value={item.additional_amount != null ? item.additional_amount : 0}
                              onChange={(e) => handleFieldChange(item.id, 'additional_amount', e.target.value)}
                              style={{
                                width: '65px',
                                textAlign: 'right',
                                padding: '3px 4px',
                                fontSize: '11.5px',
                                border: '1px solid #cbd5e1',
                                borderRadius: '4px'
                              }}
                              title="Applicable additional statutory amount"
                            />
                          </div>
                        </td>

                        {/* Solatium (Base Comp × Solatium %) */}
                        <td style={{ textAlign: 'right', fontWeight: 600, color: '#1e293b' }}>
                          ₹ {solatium.toLocaleString('en-IN')}
                        </td>

                        {/* Estimated Compensation Award */}
                        <td style={{ textAlign: 'right', fontWeight: 800, color: '#15803d', backgroundColor: '#f0fdf4' }}>
                          ₹ {estComp.toLocaleString('en-IN')}
                        </td>

                        {/* Details Breakdown Toggle */}
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => setExpandedRow(isExpanded ? null : item.id)}
                            style={{
                              padding: '3px 6px',
                              fontSize: '11px',
                              fontWeight: 700,
                              borderRadius: '4px',
                              border: isExpanded ? '1px solid #0284c7' : '1px solid #cbd5e1',
                              backgroundColor: isExpanded ? '#0284c7' : '#ffffff',
                              color: isExpanded ? '#ffffff' : '#0284c7',
                              cursor: 'pointer'
                            }}
                            title="Toggle step-by-step mathematical calculation breakdown"
                          >
                            {isExpanded ? 'Hide' : 'Steps'}
                          </button>
                        </td>
                      </tr>

                      {/* DETAILED CALCULATION BREAKDOWN ROW */}
                      {isExpanded && (
                        <tr style={{ backgroundColor: '#f8fafc', borderBottom: '2px solid #cbd5e1' }}>
                          <td colSpan={activeLevel === 'hissas' ? 17 : 15} style={{ padding: '14px 20px' }}>
                            <div style={{
                              backgroundColor: '#ffffff',
                              border: '1px solid #bae6fd',
                              borderRadius: '6px',
                              padding: '12px 16px',
                              fontSize: '12px'
                            }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e0f2fe', paddingBottom: '6px', marginBottom: '8px' }}>
                                <span style={{ fontWeight: 800, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                                  Detailed RFCTLARR Statutory Calculation Breakdown &mdash; {activeLevel === 'hissas' ? `Hissa ${hNo} (Survey ${sNo})` : `Survey ${sNo}`}
                                </span>
                                <span style={{ fontSize: '11px', color: '#64748b' }}>
                                  Landholder: <strong>{cleanOwner}</strong> &bull; Village: <strong>{item.village || 'Puttur'}</strong>
                                </span>
                              </div>

                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', lineHeight: '1.6' }}>
                                <div style={{ background: '#f8fafc', padding: '8px 10px', borderRadius: '4px', border: '1px solid #e2e8f0' }}>
                                  <div style={{ fontWeight: 700, color: '#0f766e' }}>Step 1: Land Market Value</div>
                                  <div>= Actual Affected Area (m²) &times; Market Rate (₹/m²)</div>
                                  <div style={{ fontWeight: 700, color: '#0f172a' }}>
                                    = {affArea.toLocaleString('en-IN')} m² &times; ₹ {mRate.toLocaleString('en-IN')} = <span style={{ color: '#0f766e' }}>₹ {landVal.toLocaleString('en-IN')}</span>
                                  </div>
                                  <div style={{ fontSize: '10.5px', color: '#64748b' }}>(Total parcel area {Number(item.total_area || 0).toLocaleString()} m² is not used)</div>
                                </div>

                                <div style={{ background: '#f8fafc', padding: '8px 10px', borderRadius: '4px', border: '1px solid #e2e8f0' }}>
                                  <div style={{ fontWeight: 700, color: '#0369a1' }}>Step 2: Base Compensation</div>
                                  <div>= (Land Value &times; Multiplier Factor) + Asset Value</div>
                                  <div style={{ fontWeight: 700, color: '#0f172a' }}>
                                    = (₹ {landVal.toLocaleString('en-IN')} &times; {mult}x) + ₹ {assetVal.toLocaleString('en-IN')} = <span style={{ color: '#0369a1' }}>₹ {baseComp.toLocaleString('en-IN')}</span>
                                  </div>
                                </div>

                                <div style={{ background: '#f8fafc', padding: '8px 10px', borderRadius: '4px', border: '1px solid #e2e8f0' }}>
                                  <div style={{ fontWeight: 700, color: '#4338ca' }}>Step 3: Mandatory Solatium</div>
                                  <div>= Base Compensation &times; Solatium Percentage ({solPct}%)</div>
                                  <div style={{ fontWeight: 700, color: '#0f172a' }}>
                                    = ₹ {baseComp.toLocaleString('en-IN')} &times; {solPct}% = <span style={{ color: '#4338ca' }}>₹ {solatium.toLocaleString('en-IN')}</span>
                                  </div>
                                </div>

                                <div style={{ background: '#f0fdf4', padding: '8px 10px', borderRadius: '4px', border: '1px solid #86efac' }}>
                                  <div style={{ fontWeight: 800, color: '#15803d' }}>Step 4: Total Statutory Award</div>
                                  <div>= Base Comp. + Solatium + Addl. Amount</div>
                                  <div style={{ fontWeight: 800, color: '#15803d', fontSize: '13px' }}>
                                    = ₹ {baseComp.toLocaleString('en-IN')} + ₹ {solatium.toLocaleString('en-IN')} + ₹ {addlAmt.toLocaleString('en-IN')} = ₹ {estComp.toLocaleString('en-IN')}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={activeLevel === 'hissas' ? 17 : 15} style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                    {activeDataset.length === 0
                      ? 'No affected hissas found. Please navigate to View Map, select a highway road corridor, and click Find Affected Parcels.'
                      : 'No records matched the filter criteria.'}
                  </td>
                </tr>
              )}
            </tbody>

            {/* SEPARATE COMBINED TOTAL FOOTER */}
            {filteredData.length > 0 && (
              <tfoot>
                <tr style={{ backgroundColor: '#f1f5f9', borderTop: '2px solid #94a3b8', fontWeight: 800 }}>
                  <td colSpan={activeLevel === 'hissas' ? 6 : 5} style={{ padding: '12px 10px', textAlign: 'right', color: '#1e293b', fontSize: '12px' }}>
                    Combined Total ({filteredData.length} {activeLevel === 'hissas' ? 'Hissas' : 'Parcels'}):
                  </td>
                  <td style={{ textAlign: 'right', color: '#c2410c', padding: '12px 8px', fontSize: '12px' }}>
                    {summaryMetrics.totalAffectedArea.toLocaleString('en-IN')} m²
                  </td>
                  <td colSpan={2}></td>
                  <td style={{ textAlign: 'right', color: '#0f766e', padding: '12px 8px', fontSize: '12px' }}>
                    ₹ {summaryMetrics.totalLandValue.toLocaleString('en-IN')}
                  </td>
                  <td colSpan={4}></td>
                  <td style={{ textAlign: 'right', color: '#4338ca', padding: '12px 8px', fontSize: '12px' }}>
                    ₹ {summaryMetrics.totalSolatium.toLocaleString('en-IN')}
                  </td>
                  <td style={{ textAlign: 'right', color: '#15803d', backgroundColor: '#dcfce7', padding: '12px 8px', fontSize: '13px' }}>
                    ₹ {summaryMetrics.totalEstimatedCompensation.toLocaleString('en-IN')}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Note on editable fields */}
        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            * <strong>Editable Parameters:</strong> Market Rate, Multiplication Factor, Solatium %, Asset Value, and Additional Amount are directly editable by the Competent Authority.
          </div>
          <div style={{ fontStyle: 'italic', color: '#059669', fontWeight: 600 }}>
            RFCTLARR Act 2013 Statutory Compliance: Multiplier (1.5x) &bull; Solatium (100%) &bull; Actual Severed m² Area
          </div>
        </div>

        {/* Pagination Controls */}
        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', marginTop: '16px' }}>
            <button
              type="button"
              className="gov-btn gov-btn-secondary"
              style={{ padding: '4px 10px', fontSize: '11px' }}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
            >
              Previous
            </button>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155' }}>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              className="gov-btn gov-btn-secondary"
              style={{ padding: '4px 10px', fontSize: '11px' }}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
