import React, { useState, useEffect } from 'react';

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
  'keyyur': 1100,
  'panaje': 1000
};

function getVillageRate(villageName) {
  if (!villageName) return 1200;
  const vLower = String(villageName).trim().toLowerCase();
  for (const [key, rate] of Object.entries(PUTTUR_VILLAGE_DEFAULT_RATES)) {
    if (vLower.includes(key)) return rate;
  }
  return 1200;
}

export default function Reports({ onNavigateToMap }) {
  const [reportData, setReportData] = useState(null);
  const [includeHissas, setIncludeHissas] = useState(true);
  const [includeCompensation, setIncludeCompensation] = useState(true);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('landtrack_affected_parcels');
      if (saved) {
        const parsed = JSON.parse(saved);
        setReportData(parsed);
      }
    } catch { }
  }, []);

  const parcels = reportData?.parcels || [];
  const summary = reportData?.summary;
  const totalArea = parcels.reduce((acc, p) => acc + (Number(p.affected_area) || 0), 0);

  const hissas = reportData?.hissas || [];
  const hissaSummary = reportData?.hissaSummary;
  const totalHissaArea = hissas.reduce((acc, h) => acc + (Number(h.affected_area) || 0), 0);

  // Compensation calculations for report
  const compensationParcels = parcels.map((p) => {
    const affArea = Number(p.affected_area) || 0;
    const mRate = p.market_rate != null ? Number(p.market_rate) : getVillageRate(p.village);
    const mult = p.multiplication_factor != null ? Number(p.multiplication_factor) : 1.5;
    const assetVal = p.asset_value != null ? Number(p.asset_value) : 0;
    const addlAmt = p.additional_amount != null ? Number(p.additional_amount) : 0;

    const landVal = Math.round(affArea * mRate);
    const baseComp = Math.round((landVal * mult) + assetVal);
    const solatium = Math.round(baseComp * 1.0);
    const estComp = Math.round(baseComp + solatium + addlAmt);

    return {
      ...p,
      market_rate: mRate,
      land_value: landVal,
      multiplication_factor: mult,
      asset_value: assetVal,
      solatium: solatium,
      estimated_compensation: estComp
    };
  });

  const totalCompLandVal = compensationParcels.reduce((acc, p) => acc + (p.land_value || 0), 0);
  const totalCompSolatium = compensationParcels.reduce((acc, p) => acc + (p.solatium || 0), 0);
  const totalEstimatedComp = compensationParcels.reduce((acc, p) => acc + (p.estimated_compensation || 0), 0);

  return (
    <div className="reports-page">
      <div className="gov-card report-print-container">
        <div className="gov-card-header no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="gov-card-title">Land Acquisition Assessment Report</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            {hissas.length > 0 && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--gov-navy)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includeHissas}
                  onChange={(e) => setIncludeHissas(e.target.checked)}
                  style={{ cursor: 'pointer' }}
                />
                Include Hissa Subdivisions ({hissas.length})
              </label>
            )}
            {parcels.length > 0 && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: '#15803d', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includeCompensation}
                  onChange={(e) => setIncludeCompensation(e.target.checked)}
                  style={{ cursor: 'pointer' }}
                />
                Include RFCTLARR Compensation
              </label>
            )}
            <button 
              type="button" 
              className="gov-btn gov-btn-secondary no-print" 
              style={{ padding: '5px 14px', fontSize: '12px', fontWeight: 700 }}
              onClick={() => window.print()}
              disabled={parcels.length === 0}
            >
              {parcels.length > 0 ? 'Print / Export PDF' : 'Export PDF (Pending Analysis)'}
            </button>
          </div>
        </div>

        <div className="gov-card-body report-printable-content" style={{ padding: '30px' }}>
          {/* Report Header */}
          <div className="report-header-banner" style={{ textAlign: 'center', borderBottom: '2px solid var(--gov-navy)', paddingBottom: '16px', marginBottom: '24px' }}>
            <h2 style={{ fontSize: '20px', fontWeight: 800, color: 'var(--gov-navy)', letterSpacing: '0.5px' }}>
              LANDTRACK
            </h2>
            <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--gov-navy-light)', marginTop: '4px' }}>
              Land Acquisition Analysis Report
            </h3>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Highway Infrastructure &amp; Right-of-Way Land Assessment &bull; ML Acquisition Priority
            </div>
          </div>

          {/* Report Metadata Block */}
          <div className="grid-2 report-meta-block" style={{ marginBottom: '24px', backgroundColor: '#f8fafc', padding: '16px', border: '1px solid var(--border-color)' }}>
            <div>
              <div className="gov-kv-row">
                <div className="gov-kv-label">Study Area:</div>
                <div className="gov-kv-val">Puttur Taluk, Karnataka</div>
              </div>
              <div className="gov-kv-row">
                <div className="gov-kv-label">Selected Road:</div>
                <div className="gov-kv-val">
                  {reportData?.roadName 
                    ? `${reportData.roadName}${reportData?.roadRef ? ` (${reportData.roadRef})` : ''}` 
                    : 'Awaiting Selection'}
                </div>
              </div>
            </div>
            <div>
              <div className="gov-kv-row">
                <div className="gov-kv-label">Acquisition Width:</div>
                <div className="gov-kv-val">{reportData?.width ? `${reportData.width} metres` : '-- metres'}</div>
              </div>
              <div className="gov-kv-row">
                <div className="gov-kv-label">Analysis Date:</div>
                <div className="gov-kv-val">
                  {reportData?.calculatedAt 
                    ? new Date(reportData.calculatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
                    : new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                </div>
              </div>
            </div>
          </div>

          {/* Summary Block */}
          <h4 className="report-section-title" style={{ fontSize: '14px', fontWeight: 700, color: 'var(--gov-navy)', marginBottom: '10px', textTransform: 'uppercase' }}>
            1. Executive Summary &bull; Cadastral Parcels
          </h4>
          <div className="grid-4 report-summary-grid" style={{ marginBottom: includeHissas && hissas.length > 0 ? '16px' : '24px' }}>
            <div className="report-stat-card" style={{ padding: '12px', border: '1px solid var(--border-color)', backgroundColor: '#ffffff', textAlign: 'center' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Affected Parcels</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--gov-navy)' }}>
                {parcels.length > 0 ? parcels.length : '--'}
              </div>
            </div>
            <div className="report-stat-card" style={{ padding: '12px', border: '1px solid var(--border-color)', backgroundColor: '#ffffff', textAlign: 'center' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Total Affected Area</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--gov-navy)' }}>
                {parcels.length > 0 ? `${Math.round(totalArea).toLocaleString('en-IN')} m²` : '-- m²'}
              </div>
            </div>
            <div className="report-stat-card" style={{ padding: '12px', border: '1px solid var(--border-color)', backgroundColor: '#ffffff', textAlign: 'center' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Partial Parcels</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--gov-navy-light)' }}>
                {parcels.length > 0 ? (summary?.partial_impact_count ?? parcels.filter(p => p.impact_type === 'Partial Impact').length) : '--'}
              </div>
            </div>
            <div className="report-stat-card" style={{ padding: '12px', border: '1px solid var(--border-color)', backgroundColor: '#ffffff', textAlign: 'center' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Full Parcels</div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: '#b91c1c' }}>
                {parcels.length > 0 ? (summary?.full_impact_count ?? parcels.filter(p => p.impact_type === 'Full Impact').length) : '--'}
              </div>
            </div>
          </div>

          {/* Hissa Subdivision Level Executive Summary (when present & enabled) */}
          {includeHissas && hissas.length > 0 && (
            <div style={{ marginBottom: '24px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#0369a1', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.4px' }}>
                Sub-Cadastral Summary &bull; Hissa Subdivisions
              </div>
              <div className="grid-4 report-summary-grid">
                <div className="report-stat-card" style={{ padding: '12px', border: '1px solid #bae6fd', backgroundColor: '#f0f9ff', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#0369a1' }}>Affected Hissas</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#0c4a6e' }}>
                    {hissaSummary?.total_affected_hissas ?? hissas.length}
                  </div>
                </div>
                <div className="report-stat-card" style={{ padding: '12px', border: '1px solid #bae6fd', backgroundColor: '#f0f9ff', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#0369a1' }}>Hissa Affected Area</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#0284c7' }}>
                    {Math.round(totalHissaArea).toLocaleString('en-IN')} m²
                  </div>
                </div>
                <div className="report-stat-card" style={{ padding: '12px', border: '1px solid #bae6fd', backgroundColor: '#f0f9ff', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#0369a1' }}>Partial Hissas (&lt;90%)</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#b45309' }}>
                    {hissaSummary?.partial_impact_count ?? hissas.filter(h => h.impact_type === 'Partial Impact').length}
                  </div>
                </div>
                <div className="report-stat-card" style={{ padding: '12px', border: '1px solid #bae6fd', backgroundColor: '#f0f9ff', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#0369a1' }}>Full Hissas (&ge;90%)</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#b91c1c' }}>
                    {hissaSummary?.full_impact_count ?? hissas.filter(h => h.impact_type === 'Full Impact').length}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Parcel-wise Results Table */}
          <h4 className="report-section-title" style={{ fontSize: '14px', fontWeight: 700, color: 'var(--gov-navy)', marginBottom: '10px', textTransform: 'uppercase' }}>
            2. Land Parcel Impact Schedule &amp; Priority Classification
          </h4>
          <div className="gov-table-wrapper report-table-wrapper" style={{ marginBottom: '24px', overflowX: 'auto' }}>
            <table className="gov-table report-table">
              <thead>
                <tr>
                  <th>Survey Number</th>
                  <th>Village</th>
                  <th style={{ textAlign: 'right' }}>Parcel Area (m²)</th>
                  <th style={{ textAlign: 'right' }}>Affected Area (m²)</th>
                  <th style={{ textAlign: 'right' }}>Affected %</th>
                  <th style={{ textAlign: 'center' }}>Impact Type</th>
                  <th style={{ textAlign: 'center' }}>Priority</th>
                </tr>
              </thead>
              <tbody>
                {parcels.length > 0 ? (
                  parcels.map((p, idx) => {
                    const isFull = p.impact_type === 'Full Impact';
                    const prio = p.priority || 'Medium';
                    const prioColor = prio === 'High' ? '#DC2626' : (prio === 'Medium' ? '#F59E0B' : '#2563EB');
                    const prioBg = prio === 'High' ? '#FEF2F2' : (prio === 'Medium' ? '#FFFBEB' : '#EFF6FF');
                    const prioBorder = prio === 'High' ? '#FECACA' : (prio === 'Medium' ? '#FDE68A' : '#BFDBFE');
                    return (
                      <tr key={p.id || p.parcel_id || idx}>
                        <td style={{ fontWeight: 700, color: '#0f172a' }}>
                          {p.survey_number && String(p.survey_number).trim() !== '0' ? p.survey_number : 'Not Available'}
                        </td>
                        <td>{p.village || 'Puttur'}</td>
                        <td style={{ textAlign: 'right' }}>{Number(p.total_area).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700, color: isFull ? '#b91c1c' : '#c2410c' }}>
                          {Number(p.affected_area).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>{Number(p.affected_percentage).toFixed(2)}%</td>
                        <td style={{ textAlign: 'center' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            borderRadius: '10px',
                            fontSize: '11px',
                            fontWeight: 700,
                            backgroundColor: isFull ? '#fef2f2' : '#fff7ed',
                            color: isFull ? '#b91c1c' : '#c2410c',
                            border: `1px solid ${isFull ? '#fecaca' : '#fed7aa'}`
                          }}>
                            {p.impact_type}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '3px 9px',
                            borderRadius: '12px',
                            fontSize: '11.5px',
                            fontWeight: 800,
                            backgroundColor: prioBg,
                            color: prioColor,
                            border: `1px solid ${prioBorder}`
                          }}>
                            <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: prioColor }} />
                            {prio}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
                      No analysis data has been generated yet for this report.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Section 3: Hissa Subdivision Schedule (when present & enabled) */}
          {includeHissas && hissas.length > 0 && (
            <>
              <h4 className="report-section-title" style={{ fontSize: '14px', fontWeight: 700, color: 'var(--gov-navy)', marginBottom: '10px', textTransform: 'uppercase' }}>
                3. Hissa-Level Cadastral Subdivision Impact Schedule
              </h4>
              <div className="gov-table-wrapper report-table-wrapper" style={{ marginBottom: '24px', overflowX: 'auto' }}>
                <table className="gov-table report-table">
                  <thead>
                    <tr style={{ backgroundColor: '#f0fdf4' }}>
                      <th style={{ width: '50px' }}>Sl. No.</th>
                      <th>Survey No.</th>
                      <th>Hissa No.</th>
                      <th>Parent Parcel ID</th>
                      <th>Owner Name</th>
                      <th style={{ textAlign: 'right' }}>Total Area (m²)</th>
                      <th style={{ textAlign: 'right' }}>Affected Area (m²)</th>
                      <th style={{ textAlign: 'right' }}>Affected %</th>
                      <th style={{ textAlign: 'center' }}>Impact Category</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hissas.map((h, idx) => {
                      const isFull = h.impact_type === 'Full Impact';
                      return (
                        <tr key={h.id || `${h.survey_number}_${h.hissa_number}_${idx}`}>
                          <td style={{ color: '#64748b' }}>{idx + 1}</td>
                          <td style={{ fontWeight: 700, color: '#0f172a' }}>
                            {h.survey_number && String(h.survey_number).trim() !== '0' ? h.survey_number : 'Not Available'}
                          </td>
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
                              {h.hissa_number || 'N/A'}
                            </span>
                          </td>
                          <td style={{ fontFamily: 'monospace', fontSize: '11px', color: '#475569' }}>
                            {h.parent_parcel_id || (h.parent_fid != null ? `FID #${h.parent_fid}` : 'N/A')}
                          </td>
                          <td style={{ fontWeight: 600, color: '#1e293b' }}>
                            {h.owner_name && h.owner_name !== 'None' && h.owner_name !== 'Not Available'
                              ? String(h.owner_name).replace(/\s+\d+$/, '').trim()
                              : (h.owner_name || 'Individual / Private Owner')}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {Number(h.total_area).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: isFull ? '#b91c1c' : '#c2410c' }}>
                            {Number(h.affected_area).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>
                            {Number(h.affected_percentage).toFixed(2)}%
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '2px 8px',
                              borderRadius: '10px',
                              fontSize: '11px',
                              fontWeight: 700,
                              backgroundColor: isFull ? '#fef2f2' : '#fff7ed',
                              color: isFull ? '#b91c1c' : '#c2410c',
                              border: `1px solid ${isFull ? '#fecaca' : '#fed7aa'}`
                            }}>
                              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: isFull ? '#dc2626' : '#ea580c' }} />
                              {h.impact_type}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Section 4: Preliminary Compensation Estimation Schedule */}
          {includeCompensation && parcels.length > 0 && (
            <div style={{ marginTop: '30px', pageBreakBefore: 'auto' }}>
              <h4 className="report-section-title" style={{ fontSize: '14px', fontWeight: 700, color: '#166534', marginBottom: '10px', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>4. Preliminary Compensation Estimation Schedule (RFCTLARR 2013)</span>
              </h4>

              {/* Compensation Summary Block */}
              <div className="grid-4 report-summary-grid" style={{ marginBottom: '16px' }}>
                <div className="report-stat-card" style={{ padding: '12px', border: '1px solid #bbf7d0', backgroundColor: '#f0fdf4', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#166534' }}>Affected Parcels</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#15803d' }}>{parcels.length}</div>
                </div>
                <div className="report-stat-card" style={{ padding: '12px', border: '1px solid #bbf7d0', backgroundColor: '#f0fdf4', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#166534' }}>Total Land Market Value</div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#15803d' }}>
                    ₹ {totalCompLandVal.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="report-stat-card" style={{ padding: '12px', border: '1px solid #bbf7d0', backgroundColor: '#f0fdf4', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', color: '#166534' }}>Total Solatium (100%)</div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#15803d' }}>
                    ₹ {totalCompSolatium.toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="report-stat-card" style={{ padding: '12px', border: '2px solid #86efac', backgroundColor: '#ecfdf5', textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#065f46' }}>Total Estimated Compensation</div>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: '#047857' }}>
                    ₹ {totalEstimatedComp.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Compensation Table */}
              <div className="gov-table-wrapper report-table-wrapper" style={{ marginBottom: '16px', overflowX: 'auto' }}>
                <table className="gov-table report-table">
                  <thead>
                    <tr style={{ backgroundColor: '#f0fdf4' }}>
                      <th style={{ width: '45px' }}>Sl.</th>
                      <th>Survey No.</th>
                      <th>Village</th>
                      <th style={{ textAlign: 'right' }}>Affected Area (m²)</th>
                      <th style={{ textAlign: 'right' }}>Market Rate (₹/m²)</th>
                      <th style={{ textAlign: 'right' }}>Land Value (₹)</th>
                      <th style={{ textAlign: 'center' }}>Mult.</th>
                      <th style={{ textAlign: 'right' }}>Asset Value (₹)</th>
                      <th style={{ textAlign: 'right' }}>Solatium (₹)</th>
                      <th style={{ textAlign: 'right', backgroundColor: '#dcfce7', color: '#166534', fontWeight: 800 }}>
                        Estimated Comp. (₹)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {compensationParcels.map((p, idx) => {
                      const isFull = p.impact_type === 'Full Impact';
                      return (
                        <tr key={p.id || p.parcel_id || idx}>
                          <td style={{ color: '#64748b' }}>{idx + 1}</td>
                          <td style={{ fontWeight: 700, color: '#0f172a' }}>
                            {p.survey_number && String(p.survey_number).trim() !== '0' ? p.survey_number : 'Not Available'}
                          </td>
                          <td>{p.village || 'Puttur'}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: isFull ? '#b91c1c' : '#c2410c' }}>
                            {Number(p.affected_area).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                          </td>
                          <td style={{ textAlign: 'right' }}>₹ {Number(p.market_rate).toLocaleString('en-IN')}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: '#0f766e' }}>
                            ₹ {Number(p.land_value).toLocaleString('en-IN')}
                          </td>
                          <td style={{ textAlign: 'center' }}>{p.multiplication_factor}x</td>
                          <td style={{ textAlign: 'right', color: '#64748b' }}>
                            ₹ {Number(p.asset_value || 0).toLocaleString('en-IN')}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            ₹ {Number(p.solatium).toLocaleString('en-IN')}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 800, color: '#15803d', backgroundColor: '#f0fdf4' }}>
                            ₹ {Number(p.estimated_compensation).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Statutory Note on Compensation */}
              <div style={{
                padding: '10px 14px',
                backgroundColor: '#f0fdf4',
                border: '1px solid #bbf7d0',
                borderRadius: '4px',
                fontSize: '11px',
                color: '#166534',
                marginBottom: '24px',
                lineHeight: '1.4'
              }}>
                <strong>Statutory Note on Compensation:</strong> Figures stated above are preliminary estimates formulated under the Right to Fair Compensation and Transparency in Land Acquisition, Rehabilitation and Resettlement Act (RFCTLARR), 2013 and applicable Karnataka Land Acquisition Rules. Final compensation awards are determined pursuant to statutory Joint Measurement Survey (JMS), title verification, and formal award inquiry by the Competent Authority.
              </div>
            </div>
          )}

          {/* Report Summary Notice */}
          <div className="report-footer-notice" style={{ backgroundColor: '#f8fafc', border: '1px solid var(--border-color)', padding: '14px', fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center', fontWeight: 500 }}>
            LandTrack Land Acquisition Management &bull; Corridor Evaluation and Land Survey Report &bull; Powered by ML Priority Classifier
          </div>
        </div>
      </div>
    </div>
  );
}

