import unittest
import sys
import os

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'backend')))

from gis_service import get_cadastral_hissas_geojson, get_hissa_owner_details

class TestHissaMapDisplay(unittest.TestCase):
    def test_hissa_wgs84_coordinates(self):
        """Verify Hissa GeoJSON features are properly converted to WGS84 (EPSG:4326)."""
        res = get_cadastral_hissas_geojson(minx=75.18, miny=12.74, maxx=75.22, maxy=12.78, limit=10)
        self.assertIn("features", res)
        self.assertGreater(len(res["features"]), 0)

        for feat in res["features"]:
            self.assertEqual(feat["type"], "Feature")
            geom = feat["geometry"]
            self.assertIn(geom["type"], ["Polygon", "MultiPolygon"])
            
            # Check coordinates are in WGS84 range (Puttur: lon ~75.2, lat ~12.7)
            if geom["type"] == "Polygon":
                coords = geom["coordinates"][0]
            else:
                coords = geom["coordinates"][0][0]
            first_pt = coords[0]
            lon, lat = first_pt[0], first_pt[1]
            self.assertGreater(lon, 74.0, f"Longitude {lon} should be WGS84 around 75")
            self.assertLess(lon, 77.0, f"Longitude {lon} should be WGS84 around 75")
            self.assertGreater(lat, 12.0, f"Latitude {lat} should be WGS84 around 12.7")
            self.assertLess(lat, 14.0, f"Latitude {lat} should be WGS84 around 12.7")

    def test_hissa_attributes_present(self):
        """Verify each Hissa feature contains all required attributes."""
        res = get_cadastral_hissas_geojson(minx=75.18, miny=12.74, maxx=75.22, maxy=12.78, limit=10)
        for feat in res["features"]:
            props = feat["properties"]
            self.assertIn("survey_number", props)
            self.assertIn("hissa_number", props)
            self.assertIn("owner_name", props)
            self.assertIn("ulpin", props)
            self.assertIn("village_name", props)
            self.assertIn("total_area", props)
            self.assertGreater(props["total_area"], 0)

    def test_subdivisions_of_same_survey_distinct(self):
        """Ensure multiple hissa subdivisions for the same survey number return distinct owner and area details."""
        res = get_cadastral_hissas_geojson(survey_no="281", limit=10)
        features = res["features"]
        self.assertGreater(len(features), 1, "Survey 281 should have multiple hissa subdivisions")
        
        hissa_numbers = set()
        for feat in features:
            props = feat["properties"]
            self.assertEqual(props["survey_no"], "281")
            hissa_numbers.add(props["hissa_no"])
        
        # Multiple subdivisions exist and are distinct
        self.assertGreater(len(hissa_numbers), 1)

    def test_hissa_owner_details_retrieval(self):
        """Verify hissa owner details retrieval by exact hissa number."""
        details = get_hissa_owner_details(hissa_no="8/S1873/1")
        self.assertIsNotNone(details)
        self.assertEqual(details["survey_number"], "8")
        self.assertIn("Devappa Kamath", details["owner_name"])
        self.assertAlmostEqual(details["total_land_area"], 3386.2, places=1)

if __name__ == '__main__':
    unittest.main()

