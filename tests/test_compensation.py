import unittest
import json
import os
import sys

# Add backend directory to sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

from compensation_service import (
    calculate_single_parcel_compensation,
    calculate_batch_compensation,
    get_default_market_rate,
    save_compensation_records_to_db,
    get_stored_compensation_records,
    DEFAULT_MARKET_RATE,
    DEFAULT_MULTIPLICATION_FACTOR,
    PUTTUR_VILLAGE_DEFAULT_RATES
)


class TestCompensationEstimation(unittest.TestCase):
    def setUp(self):
        self.sample_parcel = {
            "id": "PARCEL-101",
            "survey_number": "142",
            "hissa_number": "142/2A",
            "village": "Mundoor",
            "total_area": 5000.0,
            "affected_area": 120.0,
            "affected_percentage": 2.4,
            "market_rate": 1200.0,
            "multiplication_factor": 1.5,
            "asset_value": 50000.0,
            "additional_amount": 10000.0
        }

    def test_default_market_rates(self):
        """Verify Puttur Taluk village guidance values."""
        self.assertEqual(get_default_market_rate("Puttur"), 2500.0)
        self.assertEqual(get_default_market_rate("Mundoor"), 1200.0)
        self.assertEqual(get_default_market_rate("Nekkilady"), 1600.0)
        self.assertEqual(get_default_market_rate("Unknown Village"), DEFAULT_MARKET_RATE)

    def test_four_step_rfctlarr_calculation(self):
        """
        Verify exact 4-step RFCTLARR calculation:
        Step 1: Land Market Value = Affected Area × Market Rate
                120.0 m² × ₹1,200/m² = ₹1,44,000
        Step 2: Base Compensation = (Land Value × Mult Factor) + Asset Value
                (1,44,000 × 1.5) + 50,000 = 2,16,000 + 50,000 = ₹2,66,000
        Step 3: Solatium = Base Compensation × 100%
                ₹2,66,000
        Step 4: Estimated Compensation = Base Compensation + Solatium + Additional Amount
                2,66,000 + 2,66,000 + 10,000 = ₹5,42,000
        """
        result = calculate_single_parcel_compensation(self.sample_parcel)

        self.assertEqual(result["land_value"], 144000.0)
        self.assertEqual(result["base_compensation"], 266000.0)
        self.assertEqual(result["solatium"], 266000.0)
        self.assertEqual(result["estimated_compensation"], 542000.0)
        self.assertEqual(result["survey_number"], "142")
        self.assertEqual(result["hissa_number"], "142/2A")

    def test_batch_compensation_and_summary(self):
        """Verify batch calculation produces accurate summary statistics."""
        parcels = [
            {
                "id": 1,
                "survey_number": "10",
                "village": "Puttur",
                "affected_area": 100.0,
                "total_area": 1000.0,
                "market_rate": 2000.0,
                "multiplication_factor": 1.5,
                "asset_value": 0.0,
                "additional_amount": 0.0
            },
            {
                "id": 2,
                "survey_number": "11",
                "village": "Mundoor",
                "affected_area": 200.0,
                "total_area": 2000.0,
                "market_rate": 1000.0,
                "multiplication_factor": 1.5,
                "asset_value": 0.0,
                "additional_amount": 0.0
            }
        ]
        # Parcel 1: LV = 200,000; Base = 300,000; Sol = 300,000; Est = 600,000
        # Parcel 2: LV = 200,000; Base = 300,000; Sol = 300,000; Est = 600,000
        batch_res = calculate_batch_compensation(parcels, save_to_db=False)
        summary = batch_res["summary"]

        self.assertEqual(summary["total_affected_parcels"], 2)
        self.assertEqual(summary["total_affected_area_sqm"], 300.0)
        self.assertEqual(summary["total_estimated_land_value"], 400000.0)
        self.assertEqual(summary["total_estimated_compensation"], 1200000.0)
        self.assertEqual(summary["highest_parcel_compensation"], 600000.0)
        self.assertEqual(summary["average_parcel_compensation"], 600000.0)

    def test_database_persistence_fallback(self):
        """Verify compensation records can be persisted and retrieved via SQLite/PostGIS."""
        parcels = [
            calculate_single_parcel_compensation(self.sample_parcel)
        ]
        success = save_compensation_records_to_db(
            parcels,
            road_name="SH100 Puttur Nintikal Road",
            road_ref="SH100",
            width=30.0
        )
        self.assertTrue(success)

        records = get_stored_compensation_records(road_name="SH100 Puttur Nintikal Road")
        self.assertGreaterEqual(len(records), 1)
        found = any(r["survey_number"] == "142" for r in records)
        self.assertTrue(found)


if __name__ == '__main__':
    unittest.main()

