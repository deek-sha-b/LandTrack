import unittest
import json
import sqlite3
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))
import shapely.geometry
import shapely.wkb
import shapely.ops
import pyproj
from gis_service import extract_wkb_from_gpkg_blob, GPKG_PATH, get_gpkg_layer_and_srs


class TestHissaCadastralValidation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.geojson_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "datasets", "cadastral", "puttur_complete_cadastral.geojson"))
        cls.gpkg_path = GPKG_PATH
        cls.layer_name, cls.srs_id = get_gpkg_layer_and_srs(cls.gpkg_path)

        with open(cls.geojson_path, "r", encoding="utf-8") as f:
            cls.data = json.load(f)
        cls.features = cls.data.get("features", [])

    def test_01_feature_count_and_crs(self):
        self.assertGreater(len(self.features), 0, "Hissa features must exist")
        self.assertEqual(len(self.features), 31190)
        crs = self.data.get("crs", {})
        self.assertIn("32643", str(crs))

    def test_02_attributes_present(self):
        sample = self.features[0]["properties"]
        expected_fields = ["parent_fid", "survey_no", "hissa_no", "area_sqm", "owner_name", "data_source"]
        for field in expected_fields:
            self.assertIn(field, sample, f"Field {field} must be present in hissa properties")

    def test_03_parent_fid_relationship(self):
        conn = sqlite3.connect(self.gpkg_path)
        c = conn.cursor()
        c.execute(f"SELECT fid, surveynumberi, Label FROM \"{self.layer_name}\"")
        gpkg_lookup = {row[0]: (str(row[1]), str(row[2])) for row in c.fetchall()}
        conn.close()

        # Check a sample of 100 features: parent_fid + 1 == gpkg_fid
        for f in self.features[::300]:
            pfid = f["properties"].get("parent_fid")
            sno = str(f["properties"].get("survey_no"))
            gpkg_fid = pfid + 1
            self.assertIn(gpkg_fid, gpkg_lookup)
            g_sno, g_label = gpkg_lookup[gpkg_fid]
            self.assertIn(sno, (g_sno, g_label))

    def test_04_spatial_alignment_with_parent(self):
        # Sample parent_fid = 1 (GPKG fid = 2)
        hissas_pfid_1 = [f for f in self.features if f["properties"]["parent_fid"] == 1]
        self.assertGreater(len(hissas_pfid_1), 0)

        conn = sqlite3.connect(self.gpkg_path)
        c = conn.cursor()
        c.execute(f"SELECT geom FROM \"{self.layer_name}\" WHERE fid = 2")
        row = c.fetchone()
        conn.close()

        wkb = extract_wkb_from_gpkg_blob(row[0])
        parent_geom_3857 = shapely.wkb.loads(wkb)
        to_utm = pyproj.Transformer.from_crs("EPSG:3857", "EPSG:32643", always_xy=True).transform
        parent_geom_utm = shapely.ops.transform(to_utm, parent_geom_3857)

        hissa_shapes = [shapely.geometry.shape(h["geometry"]) for h in hissas_pfid_1]
        hissa_union = shapely.ops.unary_union(hissa_shapes)

        inter = hissa_union.intersection(parent_geom_utm)
        alignment_ratio = inter.area / parent_geom_utm.area
        self.assertGreater(alignment_ratio, 0.95, "Hissa union must align >= 95% with parent parcel")


if __name__ == "__main__":
    unittest.main()

