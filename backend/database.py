import os
import logging
from datetime import datetime
from sqlalchemy import create_engine, text, Column, Integer, String, Float, DateTime, Text
from sqlalchemy.orm import declarative_base, sessionmaker
from config import Config

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

Base = declarative_base()


class CompensationRecord(Base):
    """
    Persisted Compensation Evaluation Record for an affected parcel or hissa subdivision.
    Stores Land Acquisition Officer estimates according to RFCTLARR principles.
    """
    __tablename__ = 'compensation_records'

    id = Column(Integer, primary_key=True, autoincrement=True)
    parcel_id = Column(String(100), index=True, nullable=False)
    survey_number = Column(String(100), index=True, nullable=True)
    hissa_number = Column(String(100), index=True, nullable=True)
    village_name = Column(String(150), nullable=True)
    total_area = Column(Float, nullable=False, default=0.0)
    affected_area = Column(Float, nullable=False, default=0.0)
    affected_percentage = Column(Float, nullable=False, default=0.0)
    
    # Financial parameters
    market_rate = Column(Float, nullable=False, default=1200.0)         # ₹/m²
    land_value = Column(Float, nullable=False, default=0.0)             # Affected Area * Market Rate
    multiplication_factor = Column(Float, nullable=False, default=1.5)  # RFCTLARR Multiplier
    asset_value = Column(Float, nullable=False, default=0.0)           # Trees, structures, etc.
    base_compensation = Column(Float, nullable=False, default=0.0)     # (Land Value * Factor) + Asset Value
    solatium = Column(Float, nullable=False, default=0.0)              # 100% of Base Compensation
    additional_amount = Column(Float, nullable=False, default=0.0)     # Statutory interest / addl amount
    estimated_compensation = Column(Float, nullable=False, default=0.0)# Base + Solatium + Addl
    
    # Context
    road_name = Column(String(255), nullable=True)
    road_ref = Column(String(50), nullable=True)
    corridor_width = Column(Float, nullable=True, default=30.0)
    officer_name = Column(String(100), nullable=True, default='Land Acquisition Officer')
    officer_notes = Column(Text, nullable=True)
    status = Column(String(50), nullable=False, default='Preliminary Estimate')
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "parcel_id": self.parcel_id,
            "survey_number": self.survey_number or "Not Available",
            "hissa_number": self.hissa_number,
            "village_name": self.village_name or "Puttur",
            "total_area": round(float(self.total_area or 0.0), 2),
            "affected_area": round(float(self.affected_area or 0.0), 2),
            "affected_percentage": round(float(self.affected_percentage or 0.0), 2),
            "market_rate": round(float(self.market_rate or 0.0), 2),
            "land_value": round(float(self.land_value or 0.0), 2),
            "multiplication_factor": round(float(self.multiplication_factor or 1.5), 2),
            "asset_value": round(float(self.asset_value or 0.0), 2),
            "base_compensation": round(float(self.base_compensation or 0.0), 2),
            "solatium": round(float(self.solatium or 0.0), 2),
            "additional_amount": round(float(self.additional_amount or 0.0), 2),
            "estimated_compensation": round(float(self.estimated_compensation or 0.0), 2),
            "road_name": self.road_name,
            "road_ref": self.road_ref,
            "corridor_width": self.corridor_width,
            "officer_name": self.officer_name,
            "officer_notes": self.officer_notes,
            "status": self.status,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None
        }


_engine = None
_SessionLocal = None

_engine_init_attempted = False

def get_engine(force=False):
    global _engine, _engine_init_attempted
    if force:
        _engine = None
        _engine_init_attempted = False
    if _engine is None and not _engine_init_attempted:
        _engine_init_attempted = True
        try:
            _engine = create_engine(
                Config.SQLALCHEMY_DATABASE_URI,
                pool_pre_ping=True,
                pool_size=5,
                max_overflow=10,
                connect_args={"connect_timeout": 2}
            )
            # Verify connectivity
            with _engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception as e:
            logger.warning(f"Could not initialize PostgreSQL engine: {e}. Utilizing SQLite local storage fallback.")
            sqlite_path = os.path.join(Config.BASE_DIR, 'backend', 'landtrack.db')
            _engine = create_engine(f"sqlite:///{sqlite_path}", echo=False)
            
        # Ensure schema tables exist
        try:
            Base.metadata.create_all(bind=_engine)
        except Exception as e:
            logger.warning(f"Could not auto-create database tables on engine: {e}")
            
    return _engine

def get_session():
    global _SessionLocal
    engine = get_engine()
    if engine is None:
        return None
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    return _SessionLocal()

def init_db():
    """Initializes tables on the current active database engine."""
    engine = get_engine()
    if engine is not None:
        Base.metadata.create_all(bind=engine)
        logger.info("Database tables initialized successfully.")

import time

_db_status_cache = None
_db_status_last_check = 0
DB_CACHE_TTL = 10  # seconds

def check_db_connection(force=False):
    """
    Checks if PostgreSQL is reachable and verifies if the PostGIS extension is installed.
    Returns a status dict suitable for health check endpoints.
    Cached for 10s to ensure fast sub-millisecond responses.
    """
    global _db_status_cache, _db_status_last_check
    now = time.time()
    if not force and _db_status_cache is not None and (now - _db_status_last_check) < DB_CACHE_TTL:
        return _db_status_cache

    engine = get_engine()
    if not engine:
        res = {
            "connected": False,
            "postgis_installed": False,
            "database": Config.DB_NAME,
            "host": f"{Config.DB_HOST}:{Config.DB_PORT}",
            "message": "Engine initialization failed. Please verify PostgreSQL connection details in .env."
        }
        _db_status_cache = res
        _db_status_last_check = now
        return res

    
    try:
        with engine.connect() as conn:
            # Check basic connection
            conn.execute(text("SELECT 1"))
            
            # Check for PostGIS extension
            postgis_check = conn.execute(
                text("SELECT extname, extversion FROM pg_extension WHERE extname = 'postgis'")
            ).fetchone()
            
            if postgis_check:
                res = {
                    "connected": True,
                    "postgis_installed": True,
                    "postgis_version": postgis_check[1],
                    "database": Config.DB_NAME,
                    "host": f"{Config.DB_HOST}:{Config.DB_PORT}",
                    "message": "PostgreSQL database and PostGIS extension are active and connected."
                }
            else:
                res = {
                    "connected": True,
                    "postgis_installed": False,
                    "database": Config.DB_NAME,
                    "host": f"{Config.DB_HOST}:{Config.DB_PORT}",
                    "message": "Connected to PostgreSQL, but the 'postgis' extension is not enabled yet in this database. Run 'CREATE EXTENSION postgis;' to enable it."
                }
    except Exception as e:
        res = {
            "connected": False,
            "postgis_installed": False,
            "database": Config.DB_NAME,
            "host": f"{Config.DB_HOST}:{Config.DB_PORT}",
            "message": f"Could not connect to PostgreSQL ({str(e)}). Ensure PostgreSQL service is running and credentials in .env are correct."
        }

    _db_status_cache = res
    _db_status_last_check = now
    return res

