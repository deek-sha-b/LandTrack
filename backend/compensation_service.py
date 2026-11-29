"""
LandTrack - Parcel-wise Compensation Estimation Service
Study Area: Puttur Taluk, Karnataka, India
Implementation of RFCTLARR Act (Right to Fair Compensation and Transparency in Land Acquisition)
Preliminary compensation estimation module.
"""

import logging
from datetime import datetime
from database import get_engine, get_session, CompensationRecord, Base

logger = logging.getLogger(__name__)

# Default Baseline Guidance Values (₹/m²) for Puttur Taluk Villages
PUTTUR_VILLAGE_DEFAULT_RATES = {
    # Urban / Semi-Urban Frontage
    "Puttur": 2500.0,
    "Puttur (Rural)": 1800.0,
    "Kabaka": 1800.0,
    "Nekkilady": 1600.0,
    "Uppinangady": 1700.0,
    "Narimogaru": 1500.0,
    "Bannur": 1500.0,
    "Kemminje": 1600.0,
    "Aryapu": 1400.0,
    "Aryapu (Rural)": 1300.0,
    # Agricultural / Rural Interior
    "Mundoor": 1200.0,
    "Bajathuru": 1100.0,
    "Perabe": 1100.0,
    "Badagannur": 1100.0,
    "Nettanige Mudnoor": 1000.0,
    "Olapady": 1000.0,
    "Keyyur": 1100.0,
    "Panaje": 1000.0,
    "Paduvanoor": 1000.0,
}
DEFAULT_MARKET_RATE = 1200.0  # ₹/m² default for Puttur Taluk
DEFAULT_MULTIPLICATION_FACTOR = 1.5  # Standard rural factor in Karnataka under RFCTLARR


def get_default_market_rate(village_name=None):
    """Returns baseline guidance market rate per square metre for a village."""
    if not village_name:
        return DEFAULT_MARKET_RATE
    v_clean = str(village_name).strip()
    for v_key, rate in PUTTUR_VILLAGE_DEFAULT_RATES.items():
        if v_key.lower() in v_clean.lower():
            return rate
    return DEFAULT_MARKET_RATE


def validate_float(val, min_val=0.0, default=0.0, field_name="value"):
    """Validates and parses a float value, ensuring non-negativity and boundary limits."""
    if val is None or val == "":
        return default
    try:
        f_val = float(val)
        if f_val < min_val:
            logger.warning(f"Invalid negative or below minimum for {field_name}: {val}, clamped to {min_val}")
            return min_val
        return f_val
    except (ValueError, TypeError):
        logger.warning(f"Could not parse float for {field_name}: {val}, using default {default}")
        return default


def calculate_single_parcel_compensation(parcel_data, default_rate=None, default_mult=1.5):
    """
    Calculates estimated compensation for a single affected parcel:
    
    Step 1: Land Market Value
      Land Value = Affected Area (m²) × Market Rate per m² (₹)
      
    Step 2: Base Compensation
      Base Compensation = (Land Value × Multiplication Factor) + Asset Value
      
    Step 3: Solatium
      Solatium = Base Compensation × 100% (i.e. Solatium = Base Compensation)
      
    Step 4: Estimated Compensation
      Estimated Compensation = Base Compensation + Solatium + Applicable Additional Amount
    """
    p = dict(parcel_data)
    
    # 1. Affected area validation
    # Strictly extract actual affected area. Do NOT fall back to total parcel area or area_sqm!
    aff_area = validate_float(
        p.get("affected_area") if p.get("affected_area") is not None else p.get("affected_land_area"),
        min_val=0.0,
        default=0.0,
        field_name="affected_area"
    )
    
    # Total area
    tot_area = validate_float(
        p.get("total_area") or p.get("area_sqm") or aff_area,
        min_val=0.0,
        default=aff_area,
        field_name="total_area"
    )
    if tot_area <= 0:
        tot_area = aff_area
    elif aff_area > tot_area:
        # Clamped so affected area never exceeds total area
        aff_area = tot_area
        
    aff_pct = validate_float(
        p.get("affected_percentage"),
        min_val=0.0,
        default=round((aff_area / tot_area * 100.0), 2) if tot_area > 0 else 0.0,
        field_name="affected_percentage"
    )
    aff_pct = min(100.0, max(0.0, aff_pct))

    # 2. Financial inputs
    village = p.get("village") or p.get("village_name") or "Puttur"
    baseline_rate = default_rate if default_rate is not None else get_default_market_rate(village)
    
    market_rate = validate_float(
        p.get("market_rate"),
        min_val=0.0,
        default=baseline_rate,
        field_name="market_rate"
    )
    
    mult_factor = validate_float(
        p.get("multiplication_factor"),
        min_val=1.0,
        default=default_mult or DEFAULT_MULTIPLICATION_FACTOR,
        field_name="multiplication_factor"
    )
    
    solatium_pct = validate_float(
        p.get("solatium_percentage") if p.get("solatium_percentage") is not None else p.get("solatium_pct"),
        min_val=0.0,
        default=100.0,
        field_name="solatium_percentage"
    )
    
    asset_val = validate_float(
        p.get("asset_value"),
        min_val=0.0,
        default=0.0,
        field_name="asset_value"
    )
    
    additional_amt = validate_float(
        p.get("additional_amount"),
        min_val=0.0,
        default=0.0,
        field_name="additional_amount"
    )

    # 3. RFCTLARR Step-by-Step Calculation
    # Unaffected parcels (aff_area == 0) receive zero compensation
    if aff_area <= 0.0:
        land_value = 0.0
        base_compensation = 0.0
        solatium = 0.0
        estimated_compensation = 0.0
    else:
        # Step 1: Land Market Value = Actual Affected Area (m²) × Market Rate (₹/m²)
        land_value = round(aff_area * market_rate, 2)
        
        # Step 2: Base Compensation = (Land Value × Multiplication Factor) + Asset Value
        base_compensation = round((land_value * mult_factor) + asset_val, 2)
        
        # Step 3: Solatium = Base Compensation × Solatium Percentage
        solatium = round(base_compensation * (solatium_pct / 100.0), 2)
        
        # Step 4: Estimated Compensation = Base Compensation + Solatium + Additional Amount
        estimated_compensation = round(base_compensation + solatium + additional_amt, 2)

    # Identifiers
    p_id = str(p.get("id") or p.get("parcel_id") or p.get("fid") or "N/A")
    surv_no = str(p.get("survey_number") or p.get("survey_no") or "").strip()
    if not surv_no or surv_no in ('0', 'None', 'null'):
        surv_no = "Not Available"
        
    hissa_no = p.get("hissa_number") or p.get("hissa_no")
    if hissa_no:
        hissa_no = str(hissa_no).strip()
        if hissa_no in ('None', 'null', ''):
            hissa_no = None

    p.update({
        "parcel_id": p_id,
        "survey_number": surv_no,
        "hissa_number": hissa_no,
        "village_name": village,
        "total_area": round(tot_area, 2),
        "affected_area": round(aff_area, 2),
        "affected_percentage": round(aff_pct, 2),
        "market_rate": round(market_rate, 2),
        "land_value": land_value,
        "multiplication_factor": round(mult_factor, 2),
        "asset_value": round(asset_val, 2),
        "base_compensation": base_compensation,
        "solatium": solatium,
        "additional_amount": round(additional_amt, 2),
        "estimated_compensation": estimated_compensation,
        "status": "Preliminary Estimate"
    })
    
    return p


def calculate_batch_compensation(parcels_list, default_rate=None, default_mult=1.5, road_details=None, save_to_db=True):
    """
    Calculates compensation for a batch of affected parcels and hissa subdivisions.
    Computes global summary statistics and optionally persists results in the database.
    """
    if not parcels_list:
        return {
            "summary": {
                "total_affected_parcels": 0,
                "total_affected_area_sqm": 0.0,
                "total_affected_area_acres": 0.0,
                "total_estimated_land_value": 0.0,
                "total_base_compensation": 0.0,
                "total_solatium": 0.0,
                "total_estimated_compensation": 0.0,
                "highest_estimated_compensation": 0.0,
                "highest_compensation_parcel": "N/A",
                "lowest_estimated_compensation": 0.0,
                "average_estimated_compensation": 0.0,
                "status": "Preliminary Estimate"
            },
            "parcels": []
        }

    road_meta = road_details or {}
    road_name = road_meta.get("road_name") or road_meta.get("name") or "Highway Alignment"
    road_ref = road_meta.get("road_ref") or road_meta.get("ref") or ""
    corridor_width = validate_float(road_meta.get("width") or road_meta.get("width_meters"), default=30.0)

    calculated_parcels = []
    tot_area_sqm = 0.0
    tot_land_val = 0.0
    tot_base_comp = 0.0
    tot_solatium = 0.0
    tot_estimated = 0.0
    highest_comp = 0.0
    highest_parcel_id = "N/A"
    lowest_comp = float('inf')

    seen_keys = set()
    for p_raw in parcels_list:
        p_id = str(p_raw.get("id") or p_raw.get("parcel_id") or p_raw.get("fid") or "")
        s_no = str(p_raw.get("survey_number") or p_raw.get("survey_no") or "")
        h_no = str(p_raw.get("hissa_number") or p_raw.get("hissa_no") or "").strip()
        
        # Deduplication key to prevent applying compensation twice to the same parcel/hissa
        key = f"{p_id}_{s_no}_{h_no}" if h_no else f"{p_id}_{s_no}"
        if key in seen_keys:
            continue
        seen_keys.add(key)

        calc_p = calculate_single_parcel_compensation(p_raw, default_rate=default_rate, default_mult=default_mult)
        
        # Do not calculate or aggregate compensation for unaffected parcels (zero affected area)
        if calc_p["affected_area"] <= 0:
            continue

        calculated_parcels.append(calc_p)
        
        aff_a = calc_p["affected_area"]
        l_val = calc_p["land_value"]
        b_comp = calc_p["base_compensation"]
        sol = calc_p["solatium"]
        est = calc_p["estimated_compensation"]
        
        tot_area_sqm += aff_a
        tot_land_val += l_val
        tot_base_comp += b_comp
        tot_solatium += sol
        tot_estimated += est
        
        if est > highest_comp:
            highest_comp = est
            highest_parcel_id = calc_p.get("survey_number") or calc_p.get("parcel_id") or "N/A"
            if calc_p.get("hissa_number"):
                highest_parcel_id += f" (Hissa {calc_p['hissa_number']})"
                
        if est < lowest_comp:
            lowest_comp = est

    count = len(calculated_parcels)
    avg_comp = round(tot_estimated / count, 2) if count > 0 else 0.0
    if lowest_comp == float('inf'):
        lowest_comp = 0.0

    summary = {
        "total_affected_parcels": count,
        "total_affected_land_area_sqm": round(tot_area_sqm, 2),
        "total_affected_area_sqm": round(tot_area_sqm, 2),
        "total_affected_land_area_acres": round(tot_area_sqm / 4046.86, 3),
        "total_estimated_land_value": round(tot_land_val, 2),
        "total_base_compensation": round(tot_base_comp, 2),
        "total_solatium": round(tot_solatium, 2),
        "total_estimated_compensation": round(tot_estimated, 2),
        "highest_estimated_compensation": round(highest_comp, 2),
        "highest_parcel_compensation": round(highest_comp, 2),
        "highest_compensation_parcel": highest_parcel_id,
        "lowest_estimated_compensation": round(lowest_comp, 2),
        "average_estimated_compensation": avg_comp,
        "average_parcel_compensation": avg_comp,
        "currency": "INR",
        "currency_symbol": "₹",
        "legal_framework": "RFCTLARR Act Guidelines",
        "status": "Preliminary Estimate",
        "road_name": road_name,
        "road_ref": road_ref,
        "corridor_width": corridor_width,
        "updated_at": datetime.now().isoformat()
    }

    # Database Persistence
    if save_to_db:
        save_compensation_records_to_db(calculated_parcels, road_name=road_name, road_ref=road_ref, width=corridor_width)

    return {
        "summary": summary,
        "parcels": calculated_parcels
    }


def save_compensation_records_to_db(parcels_list, road_name=None, road_ref=None, width=30.0):
    """Saves or updates compensation records in database using SQLAlchemy session."""
    session = get_session()
    if session is None:
        logger.warning("No active database session available to persist compensation records.")
        return False
        
    try:
        now = datetime.now()
        for p in parcels_list:
            p_id = str(p.get("parcel_id") or p.get("id") or "")
            if not p_id or p_id == "N/A":
                continue
                
            h_no = p.get("hissa_number")
            
            # Check for existing record
            query = session.query(CompensationRecord).filter_by(parcel_id=p_id)
            if h_no:
                query = query.filter_by(hissa_number=str(h_no))
            record = query.first()
            
            if record:
                record.survey_number = p.get("survey_number")
                record.hissa_number = h_no
                record.village_name = p.get("village_name") or p.get("village")
                record.total_area = float(p.get("total_area") or 0.0)
                record.affected_area = float(p.get("affected_area") or 0.0)
                record.affected_percentage = float(p.get("affected_percentage") or 0.0)
                record.market_rate = float(p.get("market_rate") or DEFAULT_MARKET_RATE)
                record.land_value = float(p.get("land_value") or 0.0)
                record.multiplication_factor = float(p.get("multiplication_factor") or DEFAULT_MULTIPLICATION_FACTOR)
                record.asset_value = float(p.get("asset_value") or 0.0)
                record.base_compensation = float(p.get("base_compensation") or 0.0)
                record.solatium = float(p.get("solatium") or 0.0)
                record.additional_amount = float(p.get("additional_amount") or 0.0)
                record.estimated_compensation = float(p.get("estimated_compensation") or 0.0)
                record.road_name = road_name
                record.road_ref = road_ref
                record.corridor_width = width
                record.updated_at = now
            else:
                new_rec = CompensationRecord(
                    parcel_id=p_id,
                    survey_number=p.get("survey_number"),
                    hissa_number=h_no,
                    village_name=p.get("village_name") or p.get("village"),
                    total_area=float(p.get("total_area") or 0.0),
                    affected_area=float(p.get("affected_area") or 0.0),
                    affected_percentage=float(p.get("affected_percentage") or 0.0),
                    market_rate=float(p.get("market_rate") or DEFAULT_MARKET_RATE),
                    land_value=float(p.get("land_value") or 0.0),
                    multiplication_factor=float(p.get("multiplication_factor") or DEFAULT_MULTIPLICATION_FACTOR),
                    asset_value=float(p.get("asset_value") or 0.0),
                    base_compensation=float(p.get("base_compensation") or 0.0),
                    solatium=float(p.get("solatium") or 0.0),
                    additional_amount=float(p.get("additional_amount") or 0.0),
                    estimated_compensation=float(p.get("estimated_compensation") or 0.0),
                    road_name=road_name,
                    road_ref=road_ref,
                    corridor_width=width,
                    created_at=now,
                    updated_at=now
                )
                session.add(new_rec)
                
        session.commit()
        logger.info(f"Successfully persisted compensation records for {len(parcels_list)} parcels.")
        return True
    except Exception as e:
        session.rollback()
        logger.error(f"Error persisting compensation records: {e}")
        return False
    finally:
        session.close()


def get_stored_compensation_records(road_name=None, limit=500):
    """Retrieves saved compensation records from the database."""
    session = get_session()
    if session is None:
        return []
    try:
        query = session.query(CompensationRecord)
        if road_name:
            query = query.filter(CompensationRecord.road_name.ilike(f"%{road_name}%"))
        records = query.order_by(CompensationRecord.estimated_compensation.desc()).limit(limit).all()
        return [r.to_dict() for r in records]
    except Exception as e:
        logger.error(f"Error retrieving compensation records: {e}")
        return []
    finally:
        session.close()
