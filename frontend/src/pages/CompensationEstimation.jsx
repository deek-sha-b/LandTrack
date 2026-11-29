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

function getVillageRate(villageName) {
  if (!villageName) return DEFAULT_MARKET_RATE;
  const vLower = String(villageName).trim().toLowerCase();
  for (const [key, rate] of Object.entries(PUTTUR_VILLAGE_DEFAULT_RATES)) {
    if (vLower.includes(key)) return rate;
  }
  return DEFAULT_MARKET_RATE;
}

export default function CompensationEstimation({ onNavigateToMap }) {
  const [activeLevel, setActiveLevel] = useState('parcels'); // 'parcels' | 'hissas'
  const [roadInfo, setRoadInfo] = useState(null);
  const [parcels, setParcels] = useState([]);
  const [hissas, setHissas] = useState([]);
  const [filterImpact, setFilterImpact] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortKey, setSortKey] = useState('compensation_desc');
  const [page, setPage] = useState(1);
  const [pageSize] = useState(15);

  // Global batch controls
  const [batchMarketRate, setBatchMarketRate] = useState('');
  const [batchMultFactor, setBatchMultFactor] = useState('');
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

          // Initialize parcels with compensation fields if not already populated
          const rawParcels = parsed.parcels || [];
          const initParcels = rawParcels.map((p, idx) => {
            const village = p.village || 'Puttur';
            const defaultRate = getVillageRate(village);
            const mRate = p.market_rate != null ? Number(p.market_rate) : defaultRate;
            const mult = p.multiplication_factor != null ? Number(p.multiplication_factor) : DEFAULT_MULTIPLICATION_FACTOR;
            const assetVal = p.asset_value != null ? Number(p.asset_value) : 0;
            const addlAmt = p.additional_amount != null ? Number(p.additional_amount) : 0;
            const affArea = Number(p.affected_area) || 0;

            const landVal = Math.round(affArea * mRate);
            const baseComp = Math.round((landVal * mult) + assetVal);
            const solatium = Math.round(baseComp * 1.0);
            const estComp = Math.round(baseComp + solatium + addlAmt);

            return {
              ...p,
              id: p.id || p.parcel_id || p.fid || `PARCEL-${idx + 1}`,
              village: village,
              market_rate: mRate,
              multiplication_factor: mult,
              asset_value: assetVal,
              additional_amount: addlAmt,
              land_value: landVal,
              base_compensation: baseComp,
              solatium: solatium,
              estimated_compensation: estComp
            };
          });
          setParcels(initParcels);

          // Initialize hissas if present
          const rawHissas = parsed.hissas || [];
          const initHissas = rawHissas.map((h, idx) => {
            const village = h.village || 'Puttur';
            const defaultRate = getVillageRate(village);
            const mRate = h.market_rate != null ? Number(h.market_rate) : defaultRate;
            const mult = h.multiplication_factor != null ? Number(h.multiplication_factor) : DEFAULT_MULTIPLICATION_FACTOR;
            const assetVal = h.asset_value != null ? Number(h.asset_value) : 0;
            const addlAmt = h.additional_amount != null ? Number(h.additional_amount) : 0;
            const affArea = Number(h.affected_area) || 0;

            const landVal = Math.round(affArea * mRate);
            const baseComp = Math.round((landVal * mult) + assetVal);
            const solatium = Math.round(baseComp * 1.0);
            const estComp = Math.round(baseComp + solatium + addlAmt);

            return {
              ...h,
              id: h.id || `HISSA-${h.survey_number}_${h.hissa_number}_${idx}`,
              village: village,
              market_rate: mRate,
              multiplication_factor: mult,
              asset_value: assetVal,
              additional_amount: addlAmt,
              land_value: landVal,
              base_compensation: baseComp,
              solatium: solatium,
              estimated_compensation: estComp
            };
          });
          setHissas(initHissas);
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

        // Recalculate 4-step RFCTLARR
        const affArea = Number(updated.affected_area) || 0;
        const mRate = Number(updated.market_rate) || 0;
        const mult = Number(updated.multiplication_factor) || DEFAULT_MULTIPLICATION_FACTOR;
        const assetVal = Number(updated.asset_value) || 0;
        const addlAmt = Number(updated.additional_amount) || 0;

        // Step 1: Land Market Value = Affected Area × Market Rate per m²
        const landVal = Math.round(affArea * mRate);
        // Step 2: Base Compensation = (Land Value × Multiplication Factor) + Asset Value
        const baseComp = Math.round((landVal * mult) + assetVal);
        // Step 3: Solatium = Base Compensation × 100%
        const solatium = Math.round(baseComp * 1.0);
        // Step 4: Estimated Compensation = Base Compensation + Solatium + Additional Amount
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
        const assetVal = Number(item.asset_value) || 0;
        const addlAmt = Number(item.additional_amount) || 0;

        const landVal = Math.round(affArea * rate);
        const baseComp = Math.round((landVal * mult) + assetVal);
        const solatium = Math.round(baseComp * 1.0);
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
        const assetVal = Number(item.asset_value) || 0;
        const addlAmt = Number(item.additional_amount) || 0;

        const landVal = Math.round(affArea * mRate);
        const baseComp = Math.round((landVal * mult) + assetVal);
        const solatium = Math.round(baseComp * 1.0);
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

  // Reset to Baseline Guidance Rates (Puttur Taluk Government rates)
  const resetToGuidanceRates = () => {
    const listSetter = activeLevel === 'parcels' ? setParcels : setHissas;
    listSetter(prevList => {
      return prevList.map(item => {
        const defaultRate = getVillageRate(item.village);
        const mult = DEFAULT_MULTIPLICATION_FACTOR;
        const assetVal = 0;
        const addlAmt = 0;
        const affArea = Number(item.affected_area) || 0;

        const landVal = Math.round(affArea * defaultRate);
        const baseComp = Math.round((landVal * mult) + assetVal);
        const solatium = Math.round(baseComp * 1.0);
        const estComp = Math.round(baseComp + solatium + addlAmt);

        return {
          ...item,
          market_rate: defaultRate,
          multiplication_factor: mult,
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
    setSaveStatus(null);
    try {
      const response = await fetch(`${API_BASE}/compensation/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parcels: currentList,
          road_details: {
            road_name: roadInfo?.roadName,
            road_ref: roadInfo?.roadRef,
            width: roadInfo?.width
          }
        })
      });

      const data = await response.json();
      if (response.ok && data.success) {
        setSaveStatus({ success: true, message: `Successfully persisted ${data.count} compensation records to the database.` });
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

  // Active dataset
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

  // Executive Dashboard Summary Metrics
  const summaryMetrics = useMemo(() => {
    if (activeDataset.length === 0) {
      return {
        totalParcels: 0,
        totalAffectedArea: 0,
        totalLandValue: 0,
        totalEstimatedCompensation: 0,
        highestCompensation: 0,
        highestParcelName: '—',
        averageCompensation: 0
      };
    }

    let totArea = 0;
    let totLandVal = 0;
    let totEstComp = 0;
    let maxComp = 0;
    let maxParcelName = '—';

    for (const item of activeDataset) {
      const a = Number(item.affected_area) || 0;
      const lv = Number(item.land_value) || 0;
      const ec = Number(item.estimated_compensation) || 0;

      totArea += a;
      totLandVal += lv;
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
      totalAffectedArea: Math.round(totArea * 10) / 10,
      totalLandValue: totLandVal,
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
              RFCTLARR 2013 Valuation
            </span>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
              Puttur Taluk, Karnataka
            </span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 800, color: 'var(--gov-navy)', margin: '0 0 6px 0' }}>
            Parcel-wise Compensation Estimation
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
        padding: '10px 14px',
        backgroundColor: '#f8fafc',
        borderLeft: '4px solid #0284c7',
        border: '1px solid #e2e8f0',
        borderRadius: '4px',
        fontSize: '12px',
        color: '#475569',
        marginBottom: '20px',
        lineHeight: '1.5'
      }}>
        <strong>Statutory Valuation Framework:</strong> Compensation estimation follows the four-step formulation specified under the <em>Right to Fair Compensation and Transparency in Land Acquisition, Rehabilitation and Resettlement Act (RFCTLARR), 2013</em> and Karnataka rules: (1) Land Market Value = Affected Area &times; Market Rate; (2) Base Compensation = (Land Value &times; Multiplication Factor) + Asset Value; (3) Solatium = Base Compensation &times; 100%; (4) Estimated Compensation = Base Compensation + Solatium + Applicable Additional Amount. <em>All values are preliminary estimates for administrative planning, subject to statutory Joint Measurement Survey (JMS) and formal award inquiry.</em>
      </div>

      {/* Level Selection Tabs: Survey Parcels vs Hissa Subdivisions */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', borderBottom: '2px solid #e2e8f0', paddingBottom: '8px' }}>
        <button
          type="button"
          onClick={() => { setActiveLevel('parcels'); setPage(1); }}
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
          Survey Parcels Schedule ({parcels.length})
        </button>

        {hissas.length > 0 && (
          <button
            type="button"
            onClick={() => { setActiveLevel('hissas'); setPage(1); }}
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
            Hissa Subdivisions Schedule ({hissas.length})
          </button>
        )}
      </div>

      {/* =======================================================
          SECTION 4: COMPENSATION DASHBOARD SUMMARY CARDS
          ======================================================= */}
      <div className="grid-6 report-summary-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '14px',
        marginBottom: '24px'
      }}>
        {/* Card 1: Total Affected Parcels */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #0284c7' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Affected Parcels
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>
            {summaryMetrics.totalParcels > 0 ? summaryMetrics.totalParcels : '--'}
          </div>
          <div style={{ fontSize: '11px', color: '#0284c7', marginTop: '2px', fontWeight: 600 }}>
            {activeLevel === 'parcels' ? 'Cadastral Parcels' : 'Hissa Subdivisions'}
          </div>
        </div>

        {/* Card 2: Total Affected Land Area */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #0284c7' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Total Affected Area
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f172a' }}>
            {summaryMetrics.totalAffectedArea > 0 ? `${summaryMetrics.totalAffectedArea.toLocaleString('en-IN')} m²` : '-- m²'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
            {summaryMetrics.totalAffectedArea > 0 ? `${(summaryMetrics.totalAffectedArea / 4046.86).toFixed(3)} Acres` : '-- Ac'}
          </div>
        </div>

        {/* Card 3: Total Estimated Land Value */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #0d9488' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Total Land Market Value
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f766e' }}>
            {summaryMetrics.totalLandValue > 0 ? `₹ ${summaryMetrics.totalLandValue.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
            Base Land Valuation
          </div>
        </div>

        {/* Card 4: Total Estimated Compensation */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #16a34a', backgroundColor: '#f0fdf4' }}>
          <div style={{ fontSize: '11px', fontWeight: 800, color: '#166534', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Total Estimated Comp.
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#15803d' }}>
            {summaryMetrics.totalEstimatedCompensation > 0 ? `₹ ${summaryMetrics.totalEstimatedCompensation.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '11px', color: '#166534', marginTop: '2px', fontWeight: 700 }}>
            Includes 100% Solatium
          </div>
        </div>

        {/* Card 5: Highest Estimated Parcel Compensation */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #b45309' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Highest Compensation
          </div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#b45309' }}>
            {summaryMetrics.highestCompensation > 0 ? `₹ ${summaryMetrics.highestCompensation.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '10.5px', color: '#78350f', marginTop: '2px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={summaryMetrics.highestParcelName}>
            {summaryMetrics.highestParcelName}
          </div>
        </div>

        {/* Card 6: Average Estimated Compensation */}
        <div className="gov-card" style={{ padding: '14px', textAlign: 'center', borderTop: '3px solid #4f46e5' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.3px', marginBottom: '4px' }}>
            Average Per Parcel
          </div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#4338ca' }}>
            {summaryMetrics.averageCompensation > 0 ? `₹ ${summaryMetrics.averageCompensation.toLocaleString('en-IN')}` : '₹ 0'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
            Mean parcel award
          </div>
        </div>
      </div>

      {/* =======================================================
          SECTION 1: BATCH COMPENSATION INPUT & ADJUSTMENT TOOLBAR
          ======================================================= */}
      <div className="gov-card" style={{ padding: '14px 18px', marginBottom: '20px', backgroundColor: '#ffffff' }}>
        <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--gov-navy)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '10px' }}>
          Rate &amp; Parameter Configuration (Competent Officer Controls)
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
              Apply to All
            </button>
          </div>

          <div style={{ width: '1px', height: '24px', backgroundColor: '#e2e8f0' }} />

          {/* Batch Multiplication Factor */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#334155' }}>Multiplication Factor:</span>
            <input
              type="number"
              step="0.1"
              placeholder="1.5"
              value={batchMultFactor}
              onChange={(e) => setBatchMultFactor(e.target.value)}
              style={{ width: '65px', padding: '5px 8px', fontSize: '12px', border: '1px solid #cbd5e1', borderRadius: '4px' }}
            />
            <button
              type="button"
              className="gov-btn"
              style={{ padding: '5px 10px', fontSize: '11.5px', fontWeight: 700, backgroundColor: '#0284c7', color: '#fff', borderRadius: '4px' }}
              onClick={applyBatchMultFactor}
            >
              Apply to All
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
          SECTION 3: PARCEL-WISE RESULTS TABLE & CONTROLS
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
                <th style={{ padding: '10px 8px', textAlign: 'center', width: '40px' }}>Sl.</th>
                <th style={{ padding: '10px 8px' }}>Survey No.</th>
                {activeLevel === 'hissas' && <th style={{ padding: '10px 8px' }}>Hissa No.</th>}
                {activeLevel === 'hissas' && <th style={{ padding: '10px 8px' }}>Owner Name</th>}
                <th style={{ padding: '10px 8px' }}>Village</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Total Area (m²)</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Affected Area (m²)</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Affected %</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', minWidth: '100px' }}>Market Rate (₹/m²) *</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Land Value (₹)</th>
                <th style={{ padding: '10px 8px', textAlign: 'center', width: '70px' }}>Mult. Factor *</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', minWidth: '90px' }}>Asset Value (₹) *</th>
                <th style={{ padding: '10px 8px', textAlign: 'right' }}>Solatium (100%)</th>
                <th style={{ padding: '10px 8px', textAlign: 'right', backgroundColor: '#f0fdf4', color: '#166534', fontWeight: 800 }}>
                  Estimated Comp. (₹)
                </th>
              </tr>
            </thead>
            <tbody>
              {paginatedData.length > 0 ? (
                paginatedData.map((item, idx) => {
                  const sl = (page - 1) * pageSize + idx + 1;
                  const isFull = item.impact_type === 'Full Impact';
                  const sNo = item.survey_number && String(item.survey_number).trim() !== '0' ? item.survey_number : 'Not Available';
                  const hNo = item.hissa_number || '—';
                  const rawOwner = item.owner_name && item.owner_name !== 'None' ? item.owner_name : 'Private Owner';
                  const cleanOwner = String(rawOwner).replace(/\s+\d+$/, '').trim();

                  return (
                    <tr key={item.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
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
                      <td style={{ textAlign: 'right', color: '#64748b' }}>
                        {Number(item.total_area || 0).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: isFull ? '#b91c1c' : '#c2410c' }}>
                        {Number(item.affected_area || 0).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>
                        {Number(item.affected_percentage || 0).toFixed(2)}%
                      </td>

                      {/* Editable Market Rate per m² */}
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                          <span style={{ fontSize: '11px', color: '#64748b', marginRight: '3px' }}>₹</span>
                          <input
                            type="number"
                            min="0"
                            step="50"
                            value={item.market_rate != null ? item.market_rate : ''}
                            onChange={(e) => handleFieldChange(item.id, 'market_rate', e.target.value)}
                            style={{
                              width: '80px',
                              textAlign: 'right',
                              padding: '3px 6px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              color: '#0f172a',
                              border: '1px solid #cbd5e1',
                              borderRadius: '4px'
                            }}
                            title="Edit market rate per square metre"
                          />
                        </div>
                      </td>

                      {/* Land Market Value = Affected Area × Market Rate */}
                      <td style={{ textAlign: 'right', fontWeight: 600, color: '#0f766e' }}>
                        ₹ {Number(item.land_value || 0).toLocaleString('en-IN')}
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
                            width: '50px',
                            textAlign: 'center',
                            padding: '3px 4px',
                            fontSize: '11.5px',
                            border: '1px solid #cbd5e1',
                            borderRadius: '4px'
                          }}
                          title="Multiplication factor (1.0 - 2.0 under RFCTLARR Act)"
                        />
                      </td>

                      {/* Editable Asset Value */}
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                          <span style={{ fontSize: '11px', color: '#64748b', marginRight: '3px' }}>₹</span>
                          <input
                            type="number"
                            min="0"
                            step="1000"
                            value={item.asset_value != null ? item.asset_value : 0}
                            onChange={(e) => handleFieldChange(item.id, 'asset_value', e.target.value)}
                            style={{
                              width: '75px',
                              textAlign: 'right',
                              padding: '3px 6px',
                              fontSize: '11.5px',
                              border: '1px solid #cbd5e1',
                              borderRadius: '4px'
                            }}
                            title="Asset value (structures, wells, trees, immovable assets)"
                          />
                        </div>
                      </td>

                      {/* Solatium (100% of Base Compensation) */}
                      <td style={{ textAlign: 'right', fontWeight: 600, color: '#1e293b' }}>
                        ₹ {Number(item.solatium || 0).toLocaleString('en-IN')}
                      </td>

                      {/* Total Estimated Compensation */}
                      <td style={{ textAlign: 'right', fontWeight: 800, color: '#15803d', backgroundColor: '#f0fdf4' }}>
                        ₹ {Number(item.estimated_compensation || 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={activeLevel === 'hissas' ? 14 : 12} style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                    {activeDataset.length === 0
                      ? 'No affected parcels found in current analysis. Please navigate to View Map, select a highway road corridor, and click Find Affected Parcels.'
                      : 'No parcels matched the filter criteria.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Note on editable fields */}
        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>* Fields marked with an asterisk (Market Rate, Mult. Factor, Asset Value) are directly editable by the Land Acquisition Officer.</div>
          <div style={{ fontStyle: 'italic' }}>Calculated strictly in accordance with RFCTLARR 2013 / Karnataka Land Acquisition Rules</div>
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

