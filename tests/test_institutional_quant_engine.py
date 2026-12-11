import json
import unittest
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import institutional_quant_engine as iqe


class TestInstitutionalQuantEngine(unittest.TestCase):
    def test_cpcv_pbo_bounds(self):
        # Deterministic 6 strategy series over 64 bars
        strats = [[((i + j) % 7 - 3) * 0.002 for i in range(64)] for j in range(6)]
        res = iqe.compute_cpcv_pbo(strats, n_blocks=8, embargo_bars=1)
        self.assertGreaterEqual(res["pbo"], 0.0)
        self.assertLessEqual(res["pbo"], 1.0)
        self.assertEqual(res["n_splits"], 70)

    def test_hrp_weights_sum_to_one(self):
        ret_map = {
            "BTC": [0.01 * ((i % 5) - 2) for i in range(40)],
            "SPY": [0.004 * ((i % 3) - 1) for i in range(40)],
            "GOLD": [0.003 * (1 if i % 4 == 0 else -0.5) for i in range(40)],
            "NVDA": [0.012 * ((i % 6) - 2.5) for i in range(40)],
        }
        hrp = iqe.compute_ledoit_wolf_hrp(ret_map)
        w = hrp["weights"]
        self.assertEqual(len(w), 4)
        self.assertAlmostEqual(sum(w.values()), 1.0, places=3)
        for v in w.values():
            self.assertGreater(v, 0.0)

    def test_dsr_probability_range(self):
        rets = [0.003 if i % 3 != 0 else -0.001 for i in range(60)]
        dsr = iqe.compute_deflated_sharpe_ratio(rets, n_trials=80)
        self.assertGreaterEqual(dsr["dsr_prob"], 0.0)
        self.assertLessEqual(dsr["dsr_prob"], 1.0)

    def test_regime_consistency(self):
        # Flat alternating bars => low ADX, mean-reverting Hurst => must NOT be TREND
        bars = []
        for i in range(40):
            c = 100.0 + (0.2 if i % 2 == 0 else -0.2)
            bars.append({"o": c, "h": c + 0.3, "l": c - 0.3, "c": c, "v": 1000})
        reg = iqe.compute_filtered_hmm_regime(bars)
        self.assertNotIn(reg["code"], ("TREND_BULL", "TREND_BEAR"))
        probs = reg["hmm_probabilities"]
        self.assertAlmostEqual(probs["trend"] + probs["sideways"] + probs["volatile"], 1.0, places=2)

    def test_generated_outputs_and_bootstrap_size(self):
        iqe.run_engine()
        boot_path = ROOT / "api" / "v1" / "home_bootstrap.json"
        quant_path = ROOT / "api" / "v1" / "institutional_quant.json"
        mkt_path = ROOT / "api" / "v1" / "live_markets_expanded.json"
        self.assertTrue(boot_path.exists())
        self.assertTrue(quant_path.exists())
        self.assertTrue(mkt_path.exists())
        # Cold-load Home Bootstrap MUST be lightweight (<150 KB, replacing 7.69 MB load)
        self.assertLess(boot_path.stat().st_size, 150_000)
        quant = json.loads(quant_path.read_text(encoding="utf-8"))
        self.assertAlmostEqual(sum(quant["hrp_portfolio"]["weights"].values()), 1.0, places=3)
        self.assertIn("pbo", quant["cpcv_pbo"])
        self.assertIn("dsr_prob", quant["dsr"])


if __name__ == "__main__":
    unittest.main()
