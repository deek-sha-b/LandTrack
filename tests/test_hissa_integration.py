import unittest
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))
from gis_service import (
    get_road_by_id,
    generate_corridor_buffer_service,
    intersect_corridor_with_parcels,
)


class TestHissaIntegration(unittest.TestCase):
    def test_01_hissa_dataset_loading_and_attributes(self):
        """Verify Hissa dataset loads and contains all required fields."""
        from gis_service import get_hissa_dataset, get_parent_parcel_lookup
        cache = get_hissa_dataset()
        self.assertGreater(len(cache["shapes"]), 0, "Hissa shapes must be loaded")
        self.assertEqual(len(cache["shapes"]), 31190)
        self.assertIsNotNone(cache["tree"], "STRtree must be built")

        lookup = get_parent_parcel_lookup()
        self.assertGreater(len(lookup), 0, "Parent parcel lookup must be populated")

    def test_02_hissa_corridor_intersection(self):
        """Verify Hissa corridor intersection calculation and physical constraints."""
        from gis_service import intersect_corridor_with_hissas
        road = get_road_by_id("NH275", complete=True)
        self.assertIsNotNone(road)
        corridor = generate_corridor_buffer_service(road, width_meters=30.0)
        self.assertIsNotNone(corridor)

        res = intersect_corridor_with_hissas(corridor, impact_threshold=90.0)
        hissas = res.get("hissas", [])
        summary = res.get("summary", {})

        self.assertGreater(len(hissas), 0, "Must return affected hissas for NH275")
        self.assertEqual(len(hissas), summary["total_affected_hissas"])

        seen_nos = set()
        partial_found = False
        full_found = False

        for h in hissas:
            tot = h["total_area"]
            aff = h["affected_area"]
            pct = h["affected_percentage"]
            imp = h["impact_type"]
            h_no = h["hissa_no"]
            s_no = h["survey_no"]
            p_id = h["parent_parcel_id"]

            # Required fields
            self.assertTrue(h_no, "Hissa number must be present")
            self.assertTrue(s_no, "Survey number must be present")
            self.assertTrue(p_id, "Parent parcel ID must be present")
            self.assertIn("owner_name", h, "Owner name must be present")

            # Physical and percentage bounds
            self.assertGreater(tot, 0.0, "Total hissa area must be > 0")
            self.assertGreater(aff, 0.0, "Affected area must be > 0")
            self.assertLessEqual(aff, tot, f"Affected area ({aff}) cannot exceed total ({tot}) for hissa {h_no}")
            self.assertLessEqual(pct, 100.0, f"Percentage ({pct}) cannot exceed 100% for hissa {h_no}")
            self.assertGreaterEqual(pct, 0.0, f"Percentage ({pct}) cannot be negative for hissa {h_no}")

            # Impact category
            if pct >= 90.0:
                self.assertEqual(imp, "Full Impact")
                full_found = True
            else:
                self.assertEqual(imp, "Partial Impact")
                partial_found = True

            # Duplicate check
            self.assertNotIn(h_no, seen_nos, f"Duplicate hissa record {h_no}")
            seen_nos.add(h_no)

        self.assertTrue(partial_found, "Must include Partial Impact hissas")
        self.assertTrue(full_found, "Must include Full Impact hissas")

    def test_03_cadastral_hissas_geojson(self):
        """Verify Hissa GeoJSON query function with bounds and survey filtering."""
        from gis_service import get_cadastral_hissas_geojson
        # Query survey_no 91
        res = get_cadastral_hissas_geojson(survey_no="91", limit=100)
        features = res.get("features", [])
        self.assertGreater(len(features), 0, "Should find hissas with survey_no 91")
        for f in features:
            props = f["properties"]
            self.assertEqual(props["survey_no"], "91")
            self.assertIn("hissa_no", props)
            self.assertIn("parent_parcel_id", props)
            self.assertIn("owner_name", props)

    def test_04_flask_api_endpoints(self):
        """Verify Flask API endpoints for Hissas."""
        from app import app
        client = app.test_client()

        # 1. GET /api/cadastral/hissas
        res = client.get("/api/cadastral/hissas?survey_no=91&limit=50")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertIn("features", data)
        self.assertGreater(len(data["features"]), 0)

        # 2. POST /api/corridor/intersect
        road = get_road_by_id("NH275", complete=True)
        corridor = generate_corridor_buffer_service(road, width_meters=30.0)
        res_intersect = client.post("/api/corridor/intersect", json={
            "corridor": corridor,
            "road_name": "NH275",
            "width": 30.0
        })
        self.assertEqual(res_intersect.status_code, 200)
        intersect_data = res_intersect.get_json()
        self.assertIn("parcels", intersect_data)
        self.assertIn("hissas", intersect_data)
        self.assertIn("hissa_summary", intersect_data)
        self.assertGreater(len(intersect_data["hissas"]), 0)
        self.assertEqual(len(intersect_data["hissas"]), intersect_data["hissa_summary"]["total_affected_hissas"])

        # 3. POST /api/corridor/intersect-hissas
        res_hissas = client.post("/api/corridor/intersect-hissas", json={
            "corridor": corridor,
            "road_name": "NH275",
            "width": 30.0
        })
        self.assertEqual(res_hissas.status_code, 200)
        hissas_data = res_hissas.get_json()
        self.assertIn("hissas", hissas_data)
        self.assertIn("summary", hissas_data)
        self.assertGreater(len(hissas_data["hissas"]), 0)


if __name__ == "__main__":
    unittest.main()
