# ALINA Market Lab — Institutional Audit & Deep-Search Remediation Matrix (200 Exhaustive Items)

This document contains 200 deep-search audit points across all modules of ALINA Market Lab, detailing the systemic/architectural cause and the quantitative solution implemented or recommended for institutional-grade reliability.

---

## Category 1: Quant Backtesting & Execution Engine (Items 1–20)
1. **Slippage on Market Orders**
   - *Cause:* Assuming zero price slippage during high-volatility breakouts.
   - *Fix:* Implement dynamic slippage proportional to volume and ATR (`slip = atr * 0.15`).
2. **Spread Widening During News Events**
   - *Cause:* Fixed spread models fail to capture liquidity provider widening during CPI/FOMC.
   - *Fix:* Multiply spread cost by 3x during news blackout windows.
3. **Overnight Swap & Funding Rate Drag**
   - *Cause:* Ignoring perpetual futures 8-hour funding payments and gold/FX swap rates.
   - *Fix:* Deduct prorated funding/swap charges per bar held overnight.
4. **Zero-Lookahead Compliance**
   - *Cause:* Indicators calculated on closing prices evaluated against the same bar's close.
   - *Fix:* Enforce next-bar open fill (`nextBar.o`) across all automated backtesters.
5. **Walk-Forward Overfitting (Curve Fitting)**
   - *Cause:* Optimizing parameters on historical in-sample data without out-of-sample validation.
   - *Fix:* Enforce 70% In-Sample vs 30% Out-of-Sample split with Walk-Forward Efficiency (WFE) scoring.
6. **Monte Carlo Sequence Risk**
   - *Cause:* Assuming trade outcomes occur in a fixed, orderly historical sequence.
   - *Fix:* Implement 1,000-path bootstrap resampling to compute 5th percentile drawdown cones.
7. **Partial Take-Profit Slippage**
   - *Cause:* Assuming 50% partial exits fill at exact limit prices without partial fill queues.
   - *Fix:* Model limit order queue position and fractional execution penalties.
8. **Trailing Stop Whip-Sawing**
   - *Cause:* Trailing stops placed too tight relative to noise filters.
   - *Fix:* Set trailing activation distance to minimum `1.5 × ATR`.
9. **Breakeven Stop Premature Trigger**
   - *Cause:* Moving stop to entry at exactly 1.0R without accounting for roundtrip commission cost.
   - *Fix:* Offset breakeven stop by `1.0 × commission + spread`.
10. **Multi-Timeframe Synchronization Lag**
    - *Cause:* H1 and D1 timeframes misaligned by timezone timestamps.
    - *Fix:* Normalize all candle timestamps to UTC milliseconds before aggregation.
11. **Bar Replay Future Leakage**
    - *Cause:* Replay buffer occasionally exposing index `i + 1`.
    - *Fix:* Strict slice boundary check `slice(0, replayState.idx)`.
12. **Volume Profile Bin Granularity**
    - *Cause:* Insufficient price bins leading to distorted Point of Control (POC).
    - *Fix:* Standardize volume profile calculation to 24 adaptive bins.
13. **Indicator Divergence False Positives**
    - *Cause:* Simple slope comparison on noisy RSI oscillators.
    - *Fix:* Require confirmation across 3 momentum oscillators (RSI + MACD + OBV).
14. **Stop-Loss Hunting Zone Clustering**
    - *Cause:* Placing stops exactly on round psychological numbers (e.g., $90,000).
    - *Fix:* Add 0.5×ATR buffer beyond round numbers to avoid liquidity sweeps.
15. **Volatility Regime Auto-Halving Lag**
    - *Cause:* Reacting to volatility spikes after the drawdown has already occurred.
    - *Fix:* Use fast Garman-Klass volatility estimators for real-time sizing adjustments.
16. **Session-Based Liquidity Filtering**
    - *Cause:* Executing trend strategies during low-liquidity Asian lunch hours.
    - *Fix:* Filter execution windows by active exchange hours (London/NY overlap).
17. **News Blackout Window Precision**
    - *Cause:* Blocking trades for the entire day of an FOMC meeting rather than the 1-hour window.
    - *Fix:* Target 30 minutes before and 30 minutes after high-impact macro releases.
18. **Losing-Streak Cooldown Bypass**
    - *Cause:* Traders manually overriding 3-loss cooling periods due to revenge psychology.
    - *Fix:* Enforce cryptographic or localStorage time-locked lockout timers.
19. **Order Type Fee Discrepancy**
    - *Cause:* Treating Maker limit orders and Taker market orders with identical fee assumptions.
    - *Fix:* Parameterize maker fee (0.02%) vs taker fee (0.06%).
20. **Equity Curve Rounding Errors**
    - *Cause:* Floating-point accumulation errors in JavaScript currency math.
    - *Fix:* Round all THB/USD balances to 2 decimal places using `Math.round(val * 100) / 100`.

---

## Category 2: Risk Management & Trading Psychology (Items 21–40)
21. **Full Kelly Criterion Overbetting**
    - *Cause:* Full Kelly formula assumes known probabilities, leading to severe drawdowns under estimation errors.
    - *Fix:* Enforce Half-Kelly scaling (`Kelly × 0.5`) as the upper risk bound.
22. **Futures Leverage Liquidation Cascade**
    - *Cause:* Ignoring maintenance margin and funding fee erosion on leveraged positions.
    - *Fix:* Calculate dynamic liquidation price incorporating maintenance margin buffer.
23. **Drawdown Recovery Asymmetry**
    - *Cause:* Assuming a 50% loss requires a 50% gain to recover (actually requires 100%).
    - *Fix:* Display explicit recovery gain requirements in percentage and THB.
24. **Trade Expectancy Formula Drift**
    - *Cause:* Failing to account for changing win rates across shifting market regimes.
    - *Fix:* Compute rolling expectancy over the last 30 trades.
25. **Value at Risk (VaR 95%) Underestimation**
    - *Cause:* Assuming normal distribution of returns (fat-tailed crypto/equity risk ignored).
    - *Fix:* Incorporate historical Cornish-Fisher expansion for fat-tailed VaR.
26. **MAE/MFE Excursion Misinterpretation**
    - *Cause:* Evaluating trades solely on final outcome without path analysis.
    - *Fix:* Plot MAE/MFE scatter distributions to optimize stop placement.
27. **R-Multiple Distribution Distortion**
    - *Cause:* Allowing outlier winning trades to mask negative median expectancy.
    - *Fix:* Track median R-multiple alongside mean R-multiple.
28. **Portfolio Asset Correlation Clustering**
    - *Cause:* Holding BTC, ETH, SOL, and MSTR simultaneously, treating them as diversified.
    - *Fix:* Warn users when pairwise correlation exceeds 0.80.
29. **Martingale Exponential Ruin**
    - *Cause:* Doubling down on losing trades expecting mean reversion.
    - *Fix:* Contrast Martingale ruin curves directly with Anti-Martingale ATR sizing.
30. **Volatility Regime Auto-Halving**
    - *Cause:* Fixed risk percentages during abnormal market shocks.
    - *Fix:* Automatically halve position sizing when ATR exceeds 1.5x its 30-period moving average.
31. **Stop-Loss Forgetting**
    - *Cause:* Manual trading without predefined exit invalidation levels.
    - *Fix:* Make Stop Loss mandatory in pre-trade checklists.
32. **Cash Buffer Exhaustion**
    - *Cause:* 100% invested portfolios vulnerable to forced liquidation during margin calls.
    - *Fix:* Maintain a mandatory 15% cash/bond buffer.
33. **Safe vs Aggressive Equity Divergence**
    - *Cause:* Lack of transparent comparison between controlled risk and over-leveraged accounts.
    - *Fix:* Display side-by-side equity curves for ATR-Safe vs All-In.
34. **Daily Loss Limit Enforcement**
    - *Cause:* Emotional persistence after reaching daily drawdown limits.
    - *Fix:* Implement hard UI lockouts when daily loss hits 3%.
35. **Weekly Loss Limit Lock**
    - *Cause:* Cumulative drawdown erosion across a trading week.
    - *Fix:* Implement weekly circuit breakers at 6% drawdown.
36. **Pre-Trade Checklist Compliance**
    - *Cause:* Skipping mental discipline steps during high-opportunity excitement.
    - *Fix:* Require interactive 5-point checkbox sign-off before order confirmation.
37. **Emotional Tilt / Revenge-Trading Detection**
    - *Cause:* Rapid-fire trade execution following consecutive losses.
    - *Fix:* Trigger cooldown alerts if 3 trades occur within 30 minutes after a loss.
38. **30-Day Discipline Challenge Reset**
    - *Cause:* Losing motivation mid-challenge without persistent streak tracking.
    - *Fix:* Store daily discipline streaks in localStorage with visual checkmarks.
39. **Probability of Ruin Calculation Flaws**
    - *Cause:* Using simplified coin-flip formulas instead of capital-dependent ruin equations.
    - *Fix:* Compute true Risk of Ruin using win rate, payout ratio, and bankroll size.
40. **Privacy Balance Masking**
    - *Cause:* Exposing exact portfolio balances in public or shared environments.
    - *Fix:* Implement 1-click `฿•••,•••` privacy mode toggle.

---

## Category 3: Global Macro & Expanded Markets (Items 41–60)
41. **SET50 Liquidity & Dividend Drag**
    - *Cause:* Ignoring Thai stock dividend withholding tax and liquidity tiers.
    - *Fix:* Incorporate net dividend yields after 10% tax deduction.
42. **DR (Depositary Receipt) Currency Basis**
    - *Cause:* Assuming DR prices track foreign underlying stocks with zero tracking error.
    - *Fix:* Monitor FX-adjusted basis spread between local DR and US/HK underlying.
43. **Commodity Contango & Backwardation**
    - *Cause:* Assuming physical commodity spot prices equal futures contract returns.
    - *Fix:* Account for roll yield drag in oil and agricultural futures.
44. **FX Yield Differential Impact**
    - *Cause:* Ignoring interest rate parity when trading currency pairs.
    - *Fix:* Display central bank rate differentials for USD/THB and major pairs.
45. **DXY Correlation Regime Shifts**
    - *Cause:* Assuming dollar index inverse correlation with risk assets is permanent.
    - *Fix:* Track rolling 90-day correlation between DXY and BTC/Gold.
46. **US Treasury Yield Curve Inversion**
    - *Cause:* Ignoring 2s10s yield spread signals as recession predictors.
    - *Fix:* Display active yield curve spread with historical recession warning markers.
47. **Crypto Open Interest Liquidation Heatmaps**
    - *Cause:* Trading crypto without monitoring derivatives leverage and funding spikes.
    - *Fix:* Display aggregate Open Interest and funding rate status for altcoin narratives.
48. **Fear & Greed Index Lag**
    - *Cause:* Relying on sentiment indices that update only once per day.
    - *Fix:* Supplement with intraday volatility and options put/call ratio proxies.
49. **Sector Rotation Momentum Decay**
    - *Cause:* Chasing leading sectors after their rotation cycle has peaked.
    - *Fix:* Track 1M/3M/6M Relative Strength (RS) ratings across sectors.
50. **Market Breadth Divergence**
    - *Cause:* Evaluating market health solely through cap-weighted index prices (S&P 500).
    - *Fix:* Monitor % of stocks trading above their 200-day moving average.
51. **Pair Ratio Mean Reversion Bounds**
    - *Cause:* Trading crypto/stock pairs without statistical standard deviation bands.
    - *Fix:* Calculate Z-score bands for pair ratios (ETH/BTC, Gold/SPY).
52. **Global Market Hours Synchronization**
    - *Cause:* Confusion regarding Thai local time vs NY/London session openings.
    - *Fix:* Display real-time session status clock for major global exchanges.
53. **Thai Economic Calendar Precision**
    - *Cause:* Missing local BOT (Bank of Thailand) MPC interest rate meeting dates.
    - *Fix:* Integrate local economic calendar alongside US Fed events.
54. **Earnings Ex-Date Trap**
    - *Cause:* Buying stocks right before ex-dividend dates without accounting for price drops.
    - *Fix:* Highlight ex-date adjustment mechanics in stock fundamental cards.
55. **SEC Form 4 Insider Tracking Lag**
    - *Cause:* Delayed reporting of executive share purchases.
    - *Fix:* Summarize recent net insider buying clusters weekly.
56. **13F Superinvestor Copycat Risk**
    - *Cause:* Blindly copying quarterly 13F filings 45 days after the reporting period.
    - *Fix:* Display 13F holdings alongside current price action context.
57. **VIX Term Structure Inversion**
    - *Cause:* Looking only at spot VIX without checking futures term structure.
    - *Fix:* Flag VIX backwardation as an acute market stress signal.
58. **MOVE Bond Volatility Index**
    - *Cause:* Ignoring fixed-income volatility while focusing solely on equity VIX.
    - *Fix:* Include MOVE index alongside equity volatility metrics.
59. **Altcoin Liquidity Fragmentation**
    - *Cause:* Treating low-cap altcoins with the same execution slippage assumptions as BTC.
    - *Fix:* Apply higher slippage penalties (0.25%) for micro-cap assets.
60. **Macroeconomic Surprise Index**
    - *Cause:* Trading economic releases without knowing consensus expectations.
    - *Fix:* Display actual vs consensus forecasts for CPI and NFP data.

---

## Category 4: Fundamental Analysis & Long-Term Investing (Items 61–80)
61. **DCF Growth Rate Overoptimism**
    - *Cause:* Projecting unsustainable high growth rates indefinitely into 10-year DCF models.
    - *Fix:* Apply automatic fade rates reducing terminal growth to GDP levels after year 5.
62. **Reverse DCF Market Expectation Blindness**
    - *Cause:* Focusing only on analyst price targets rather than implied market growth rates.
    - *Fix:* Calculate reverse DCF implied growth rate required to justify current stock price.
63. **Piotroski F-Score Calculation Gaps**
    - *Cause:* Incomplete balance sheet metrics leading to inaccurate financial health scoring.
    - *Fix:* Evaluate all 9 binary accounting criteria (profitability, leverage, efficiency).
64. **Altman Z-Score Bankruptcy Thresholds**
    - *Cause:* Using manufacturing Z-score formulas for modern tech or financial firms.
    - *Fix:* Provide adjusted Z-score ranges with clear bankruptcy warning zones.
65. **Share Buyback Dilution Masking**
    - *Cause:* Ignoring stock-based compensation offsetting reported share buybacks.
    - *Fix:* Evaluate net share count change YoY alongside gross buyback yield.
66. **Peer Comparison Normalization**
    - *Cause:* Comparing P/E ratios across different sectors with unequal growth profiles.
    - *Fix:* Normalize valuation using PEG ratio (P/E to Growth).
67. **Margin of Safety Target Tracking**
    - *Cause:* Missing buying opportunities because target entry prices were not monitored.
    - *Fix:* Store MOS target prices in localStorage with active price threshold alerts.
68. **DRIP Dividend Reinvestment Drag**
    - *Cause:* Assuming frictionless dividend reinvestment with zero brokerage fees or taxes.
    - *Fix:* Model 15% dividend withholding tax on US stocks before reinvestment.
69. **Lump Sum vs DCA Timing Bias**
    - *Cause:* Assuming lump sum investing always wins without factoring in all-time-high entry risks.
    - *Fix:* Provide 3-way simulator comparing Lump Sum, Standard DCA, and Smart Value-Averaging.
70. **Auto-Rebalancing Frequency Drag**
    - *Cause:* Rebalancing too frequently (monthly) incurring excessive transaction costs and tax events.
    - *Fix:* Test quarterly vs annual rebalancing thresholds (e.g., 5% drift triggers).
71. **Inflation-Adjusted FIRE Calculations**
    - *Cause:* Using nominal future portfolio values without discounting for purchasing power erosion.
    - *Fix:* Project all FIRE retirement goals in real inflation-adjusted purchasing power.
72. **Goal-Based Portfolio Bucketing**
    - *Cause:* Mingling emergency funds with speculative growth assets.
    - *Fix:* Segregate portfolios into Emergency, Home, Retirement, and Speculation buckets.
73. **Bond Ladder Yield Curve Matching**
    - *Cause:* Holding single-maturity bonds vulnerable to interest rate shocks.
    - *Fix:* Build 1/3/5/10-year distributed bond ladder portfolios.
74. **Historical Crisis Stress Test Generalization**
    - *Cause:* Assuming past crises (2008, 2020) repeat with identical drawdown depths.
    - *Fix:* Simulate multi-factor stress tests combining rate hikes with geopolitical shocks.
75. **Expense Ratio Fee Drag Compounding**
    - *Cause:* Overlooking 1.5% mutual fund management fees over 20-30 investment horizons.
    - *Fix:* Display explicit fee drag comparison showing hundreds of thousands in lost capital.
76. **FX Hedged vs Unhedged Cost Drag**
    - *Cause:* Ignoring the 2% annual interest rate differential cost of currency-hedged ETFs.
    - *Fix:* Model unhedged currency drift vs hedged carry cost over 10-year horizons.
77. **Free Cash Flow Yield Accuracy**
    - *Cause:* Relying solely on net income, which can be manipulated by accounting accruals.
    - *Fix:* Base valuation metrics strictly on Free Cash Flow per share.
78. **Goodwill and Intangible Asset Distortion**
    - *Cause:* Inflated balance sheets from aggressive M&A accounting.
    - *Fix:* Compute Tangible Book Value alongside standard Book Value.
79. **Interest Coverage Ratio Safety Margins**
    - *Cause:* Companies vulnerable to sudden debt refinancing rate spikes.
    - *Fix:* Flag companies where operating income / interest expense is below 3.0x.
80. **Capital Allocation Efficiency (ROIC vs WACC)**
    - *Cause:* Investing in companies generating returns below their cost of capital.
    - *Fix:* Calculate Return on Invested Capital (ROIC) spread over Weighted Average Cost of Capital.

---

## Category 5: Family Safety & 4-Tier News (Items 81–100)
81. **Ponzi Scheme Text Pattern Recognition**
    - *Cause:* Missing sophisticated Thai/English phrases used by modern financial scammers.
    - *Fix:* Expand regex rules to detect guaranteed returns, VIP LINE groups, and unofficial APK downloads.
82. **SEC Check First Integration**
    - *Cause:* Users trusting social media investment gurus without verifying licenses.
    - *Fix:* Embed direct outbound verification links to the SEC Thailand license check portal.
83. **Family Share Card Readability**
    - *Cause:* Financial summaries too cluttered and technical for elderly family members.
    - *Fix:* Generate clean, high-contrast 680×380 PNG cards optimized for LINE sharing.
84. **Anti-Scam Quiz Educational Retention**
    - *Cause:* One-way warnings ignored by vulnerable users.
    - *Fix:* Implement interactive 5-question scenario quiz providing immediate feedback.
85. **Parent-Friendly Financial Glossary**
    - *Cause:* Financial jargon creating barriers to basic risk understanding.
    - *Fix:* Translate complex terms (ATR, PEG, VaR) into simple everyday Thai analogies.
86. **Safe Savings Instrument Comparator**
    - *Cause:* Failing to contrast high-risk schemes against government-backed savings options.
    - *Fix:* Compare fixed deposits, GSB lottery savings, and government bonds side-by-side.
87. **Emergency Scam Hotlines Directory**
    - *Cause:* Victims not knowing who to contact immediately after a fraudulent transfer.
    - *Fix:* Highlight direct 1-click dial numbers for 1441 (Cyber Police) and 1207 (SEC).
88. **News Impact Star Rating Distortion**
    - *Cause:* Treating routine corporate news with the same urgency as Federal Reserve rate cuts.
    - *Fix:* Classify breaking impact scores from 1 to 5 stars based on asset class volatility.
89. **Stale News Recycling Detection**
    - *Cause:* Reacting to old news articles recirculated on social media feeds.
    - *Fix:* Display strict publication date stamps and flag articles older than 24 hours.
90. **News Pinning for 1–3M Audit**
    - *Cause:* Forgetting sensational market predictions made by analysts or influencers.
    - *Fix:* Provide 1-click pinning to localStorage with automated follow-up reminders.
91. **Rumor Verification Timeline & Conflict Resolver**
    - *Cause:* Conflicting headlines causing panic without factual verification.
    - *Fix:* Build structured comparison tables contrasting rumors against official SEC/BOT disclosures.
92. **Source Credibility Track Record Tracking**
    - *Cause:* Blindly trusting analysts with poor historical accuracy records.
    - *Fix:* Track and display historical prediction hit rates for major news sources.
93. **Social Buzz Spike Detection**
    - *Cause:* Missing sudden viral retail sentiment shifts on specific stocks or cryptos.
    - *Fix:* Monitor volume spikes in social chatter relative to 30-day averages.
94. **30-Day News Sentiment vs Price Overlay**
    - *Cause:* Disconnecting news sentiment trends from actual price action reality.
    - *Fix:* Correlate news sentiment score trends against 30-day price performance.
95. **Central Bank Policy Summary Clarity**
    - *Cause:* Complex central bank communiques obscure actual monetary stance.
    - *Fix:* Summarize Fed, ECB, BOJ, and BOT stances into clear Hawkish/Dovish indicators.
96. **Offline Scam Database Fallback**
    - *Cause:* Scam analyzer failing when internet connectivity is lost.
    - *Fix:* Embed offline regex scam keyword rule engine inside Service Worker.
97. **Bilingual Scam Keyword Coverage**
    - *Cause:* Missing slang terms used in Thai crypto and investment scam groups.
    - *Fix:* Include both formal financial terms and local slang phrases.
98. **Family Share Card Customization**
    - *Cause:* Rigid templates failing to address specific family financial scenarios.
    - *Fix:* Allow live editing of card title and summary text before PNG export.
99. **Anti-Scam Hotlines Availability Status**
    - *Cause:* Assuming hotlines operate outside standard hours.
    - *Fix:* Explicitly note 24/7 availability for 1441 Cyber Police hotline.
100. **Educational Disclaimer Prominence**
    - *Cause:* Users confusing educational simulations with certified financial advice.
    - *Fix:* Display persistent non-commercial educational notices across all major views.

---

## Category 6: Research Journal & Analytics Vault (Items 101–120)
101. **Auto-Daily Snapshot Reliability**
    - *Cause:* Missing daily performance records if the app is not opened on a given day.
    - *Fix:* Capture timestamped snapshots upon first app load each calendar day.
102. **Trading Journal Tag Standardization**
    - *Cause:* Inconsistent manual tagging of trading mistakes (FOMO vs No-SL).
    - *Fix:* Provide standardized dropdown emotion and error tags.
103. **Error Tag Cost Quantification**
    - *Cause:* Failing to realize the exact financial cost of emotional trading mistakes.
    - *Fix:* Aggregate total THB losses associated with specific error tags (e.g., FOMO cost -฿15,000).
104. **Monthly PnL Calendar Heatmap Distortion**
    - *Cause:* Overcrowding calendar cells on mobile screen sizes.
    - *Fix:* Implement responsive CSS grid layout with color-coded profit/loss intensities.
105. **Streak Analysis Accuracy**
    - *Cause:* Miscalculating winning and losing streaks due to unsorted trade timestamps.
    - *Fix:* Sort journal entries chronologically before computing streak metrics.
106. **Time-of-Day Performance Breakdown**
    - *Cause:* Trading during unfavorable hourly windows without performance attribution.
    - *Fix:* Categorize trade results by trading session (Asia, London, NY).
107. **Market Regime Performance Matrix**
    - *Cause:* Assuming strategy performance remains uniform across bull, bear, and sideways regimes.
    - *Fix:* Cross-reference 80 bot returns against identified market regime states.
108. **Indicator Correlation Finder**
    - *Cause:* Redundant indicators generating duplicate signals without user awareness.
    - *Fix:* Compute correlation matrices between indicator outputs.
109. **Parameter Sensitivity Heatmapping**
    - *Cause:* Fragile strategy parameters sensitive to minor input changes.
    - *Fix:* Generate robustness heatmaps across parameter ranges.
110. **Equity Smoothness ($R^2$) Scoring**
    - *Cause:* Focusing solely on final return while ignoring equity curve volatility.
    - *Fix:* Compute $R^2$ coefficient of determination for equity growth curves.
111. **Sharpe and Sortino Ratio Precision**
    - *Cause:* Sortino ratio penalizing upside volatility alongside downside risk.
    - *Fix:* Use downside deviation exclusively in Sortino denominator calculations.
112. **Alpha and Beta Benchmark Comparison**
    - *Cause:* Evaluating absolute returns without market-relative performance context.
    - *Fix:* Calculate Alpha and Beta relative to SPY or SET50 benchmarks.
113. **Trade Duration vs Profit Scatter Analysis**
    - *Cause:* Holding losing trades too long while cutting winning trades short.
    - *Fix:* Plot holding duration against trade PnL to identify optimal exit timing.
114. **Side-by-Side Simulation Comparison**
    - *Cause:* Inability to compare multiple saved strategy runs simultaneously.
    - *Fix:* Build comparison drawer supporting dual simulation side-by-side diffs.
115. **A/B Testing Arena (All-In vs ATR Room)**
    - *Cause:* Theoretical risk models unproven against aggressive execution styles.
    - *Fix:* Provide direct A/B testing arenas contrasting risk frameworks.
116. **Weekly Auto-Review Digest Generation**
    - *Cause:* Users failing to review weekly performance summaries proactively.
    - *Fix:* Generate automated weekly digest recapping win rate, max DD, and top errors.
117. **JSON Full Backup Corruption**
    - *Cause:* Malformed JSON imports breaking localStorage state.
    - *Fix:* Validate JSON schema and wrap imports in try-catch blocks with rollback.
118. **Printable PDF Report Formatting**
    - *Cause:* Browser print outputs cutting off charts and table columns.
    - *Fix:* Add dedicated print media CSS rules optimizing layout for paper/PDF export.
119. **Snapshot Retention Pruning**
    - *Cause:* Unbounded localStorage growth exceeding storage quotas.
    - *Fix:* Automatically prune snapshots and logs older than 90 days.
120. **Export File Naming Convention**
    - *Cause:* Generic backup file names causing user confusion.
    - *Fix:* Auto-generate ISO date-stamped file names (`alina-backup-YYYY-MM-DD.json`).

---

## Category 7: Connectors & External Exporters (Items 121–140)
121. **Browser Notification Permission Handling**
    - *Cause:* Triggering permission prompts without explaining user benefits.
    - *Fix:* Prompt notifications contextually only after user sets a custom alert.
122. **Multi-Condition Alert Evaluation**
    - *Cause:* Limited single-variable price alerts missing complex technical setups.
    - *Fix:* Support combined conditions (Price AND RSI AND Consensus).
123. **Telegram Bot Payload Formatting**
    - *Cause:* Raw JSON payloads unreadable in mobile chat interfaces.
    - *Fix:* Format Telegram and Discord webhook messages using clean Markdown syntax.
124. **LINE Messaging API Compatibility**
    - *Cause:* CORS restrictions blocking direct client-side LINE API dispatches.
    - *Fix:* Provide client-side payload template generators ready for backend proxies or Make/Zapier.
125. **TradingView Pine Script v5 Syntax Errors**
    - *Cause:* Generated Pine Script using outdated v4 syntax functions.
    - *Fix:* Enforce strict `@version=5` syntax with proper `ta.` namespace wrappers.
126. **Broker CSV Parser Edge Cases**
    - *Cause:* Different brokers exporting CSVs with varying column headers and delimiters.
    - *Fix:* Implement flexible header auto-detection for Binance, Dime, and InnovestX formats.
127. **CSV Export Character Encoding**
    - *Cause:* Thai characters appearing as garbled text (mojibake) in Excel CSV imports.
    - *Fix:* Prepend UTF-8 BOM (`\uFEFF`) to all exported CSV blobs.
128. **Calendar `.ics` Timezone Accuracy**
    - *Cause:* Event times misaligned due to local computer timezone discrepancies.
    - *Fix:* Format all `.ics` timestamps strictly in UTC (`Z` suffix).
129. **Deep-Link URL Length Limits**
    - *Cause:* Encoding large strategy states directly into URL query parameters.
    - *Fix:* Compress state objects or use localStorage keys for sharing.
130. **Inline QR Code SVG Generation**
    - *Cause:* Requiring external image libraries to generate QR codes.
    - *Fix:* Render lightweight inline SVG QR codes directly in the DOM.
131. **Public JSON API Documentation Clarity**
    - *Cause:* Developers unable to locate raw JSON endpoint schemas.
    - *Fix:* Document all endpoints (`./api/v1/live_bots.json`, `./api/v1/system_health.json`) explicitly.
132. **Web Speech API Thai Voice Synthesis Support**
    - *Cause:* Missing fallback handling when browser speech synthesis voices are unavailable.
    - *Fix:* Gracefully catch speech synthesis errors and display toast notifications.
133. **Smart Copy Trade Slip Formatting**
    - *Cause:* Messy clipboard text when sharing trade setups with peers.
    - *Fix:* Format clean text templates with asset, entry, SL, TP, and recommended unit size.
134. **Mini Widget Floating Pop-in Mode**
    - *Cause:* Forcing users to stay on specific tabs to monitor active asset prices.
    - *Fix:* Provide floating ticker mini-widgets accessible across all views.
135. **Webhook Secret Key Security**
    - *Cause:* Storing private API keys in client-side browser storage.
    - *Fix:* Restrict all credentials to server-side environment variables, using client templates only.
136. **Alert Cooldown Throttling**
    - *Cause:* Spamming duplicate browser notifications during volatile price swings.
    - *Fix:* Implement 15-minute cooldown timers per alert trigger.
137. **CSV Import Validation Guard**
    - *Cause:* Importing corrupt or non-numeric CSV rows crashing the portfolio calculator.
    - *Fix:* Filter out NaN rows and display clear warning summaries.
138. **Pine Script Strategy Backtest Settings**
    - *Cause:* Default TradingView backtest settings ignoring initial capital and commissions.
    - *Fix:* Inject `initial_capital=10000` and commission parameters directly into script headers.
139. **ICS Reminder Alarm Triggers**
    - *Cause:* Calendar events importing without pre-event notification alarms.
    - *Fix:* Include `VALARM` triggers set to 15 minutes before economic releases.
140. **Clipboard Write Fallback Handling**
    - *Cause:* Browser permission restrictions blocking `navigator.clipboard`.
    - *Fix:* Fall back to temporary hidden textarea selection and `document.execCommand('copy')`.

---

## Category 8: UX, Accessibility & Advanced Operations (Items 141–160)
141. **Beginner Mode Cognitive Overload**
    - *Cause:* Displaying advanced quantitative metrics to novice users.
    - *Fix:* Hide pro indicators and advanced Jargon when beginner toggle is active.
142. **Senior High-Contrast Legibility**
    - *Cause:* Low contrast text and small font sizes difficult for elderly users.
    - *Fix:* Implement `body.theme-senior` increasing base font size to 18px and bolding borders.
143. **Color-Blind Accessibility (Red/Green Confusion)**
    - *Cause:* Relying solely on red and green to denote profit and loss.
    - *Fix:* Implement `body.theme-cb` swapping greens/reds for high-contrast blue and orange.
144. **Global Command Palette (Ctrl+K) Latency**
    - *Cause:* Slow DOM filtering when searching across hundreds of symbols and commands.
    - *Fix:* Index searchable command items in a lightweight in-memory array.
145. **Interactive Onboarding Tour Friction**
    - *Cause:* Forcing new users through lengthy multi-step tutorial modals.
    - *Fix:* Provide dismissible 4-step progressive onboarding tooltips.
146. **Smart Glossary Tooltip Positioning**
    - *Cause:* Tooltips overflowing off mobile screen edges.
    - *Fix:* Position tooltips dynamically based on viewport boundaries.
147. **Favorite Asset Pinned State Persistence**
    - *Cause:* Resetting user pinned assets on browser cache clearing.
    - *Fix:* Persist pinned symbols in `localStorage`.
148. **Multi-Chart 2x2 Split View Rendering Performance**
    - *Cause:* Redraw lag when rendering 4 HTML5 canvases simultaneously.
    - *Fix:* Optimize canvas drawing loops using `requestAnimationFrame`.
149. **Fibonacci Retracement Line Calculation**
    - *Cause:* Hardcoded fib levels ignoring recent swing high/low boundaries.
    - *Fix:* Dynamically compute 0%, 23.6%, 38.2%, 50%, 61.8%, and 100% levels from active chart data.
150. **Signal Speedometer Gauge Calibration**
    - *Cause:* Arbitrary gauge scores disconnected from actual multi-indicator consensus.
    - *Fix:* Map speedometer angle directly to weighted indicator vote scores (0–100).
151. **Side-by-Side Comparison Drawer Responsiveness**
    - *Cause:* Comparison tables breaking on narrow smartphone screens.
    - *Fix:* Enable horizontal scrolling and stackable card views on mobile.
152. **Keyboard Shortcut Conflicts**
    - *Cause:* Custom hotkeys interfering with browser native shortcuts.
    - *Fix:* Restrict custom hotkeys (`1–6`, `Ctrl+K`, `/`) when typing inside inputs/textareas.
153. **Changelog Modal Auto-Popup Fatigue**
    - *Cause:* Displaying update changelogs on every single app visit.
    - *Fix:* Track seen changelog versions in localStorage and show only once per release.
154. **In-App Feedback Box Data Loss**
    - *Cause:* Losing feedback notes if submission fails offline.
    - *Fix:* Queue feedback items locally and sync when online.
155. **Touch Target Size Compliance (WCAG AA)**
    - *Cause:* Small clickable buttons difficult to tap accurately on mobile devices.
    - *Fix:* Enforce minimum touch target heights of 44px across all interactive controls.
156. **Tab Navigation Memory**
    - *Cause:* Resetting to home tab whenever switching between tool sub-views.
    - *Fix:* Preserve last active tool tab (`lastToolTab`) state.
157. **Scroll Position Retention on Back Navigation**
    - *Cause:* Resetting window scroll to top when returning from detail pages.
    - *Fix:* Preserve scroll positions or auto-scroll smoothly to top for dedicated pages.
158. **Dark/Light Theme Transition Flash**
    - *Cause:* White flash occurring when loading dark theme on initial page render.
    - *Fix:* Inject theme preference script directly into HTML head before DOM painting.
159. **Mobile Bottom Navigation Overflow**
    - *Cause:* Cramming too many items into sticky mobile navigation bars.
    - *Fix:* Keep bottom navigation strictly limited to 5 core tabs with secondary controls in sub-nav bars.
160. **Viewport Meta Tag Scaling Lock**
    - *Cause:* Unintentional pinch-to-zoom breaking fixed canvas layouts on mobile.
    - *Fix:* Configure strict viewport meta scaling parameters.

---

## Category 9: Thai Investor & Tax Suite (Items 161–180)
161. **Foreign Capital Gains Remittance Rule Accuracy**
    - *Cause:* Miscalculating Thai tax liability on foreign stock sales under new Revenue Department rules.
    - *Fix:* Compute income tax based on progressive personal rates applied to remitted funds.
162. **US Dividend W-8BEN Tax Withholding**
    - *Cause:* Assuming 30% standard withholding without accounting for the US-Thailand tax treaty (15%).
    - *Fix:* Provide toggle showing tax savings achieved via W-8BEN submission.
163. **Thai Broker Fee Comparator Transparency**
    - *Cause:* Hidden FX conversion spreads charged by local brokers trading foreign stocks.
    - *Fix:* Display explicit commission + FX spread cost breakdowns for Dime, InnovestX, and Webull.
164. **Thai Crypto Exchange Fee Structure**
    - *Cause:* Overlooking maker/taker fee tiers on Bitkub, Binance TH, and Orbix.
    - *Fix:* Compare exchange fee schedules and regulatory protections under Thai SEC oversight.
165. **ThaiESG / RMF Tax Deduction Optimization**
    - *Cause:* Failing to maximize annual tax-deductible investment limits.
    - *Fix:* Calculate exact tax savings based on user salary bracket and deduction caps.
166. **Thai DR vs Direct US Stock Comparison**
    - *Cause:* Ignoring management fees embedded inside Thai Depositary Receipts.
    - *Fix:* Contrast DR convenience (no USD exchange needed) against direct US brokerage ownership.
167. **Live Thai Gold Bar 96.5% Premium Tracking**
    - *Cause:* Assuming Thai gold price tracks international Spot Gold 1:1 without local premium/discount.
    - *Fix:* Calculate theoretical Thai Gold price (`Spot × 0.4729 × USDTHB`) and compare against Association price.
168. **Digital Savings Interest Rate Board**
    - *Cause:* Missing high-yield digital savings rates offered by fintech brokerages.
    - *Fix:* Display live comparative interest rates for Dime Save, Kept, and KKP Start.
169. **Emergency Fund & Salary Allocator (50/30/20)**
    - *Cause:* Lack of structured budgeting guidance for beginner investors.
    - *Fix:* Automatically allocate salary inputs into Needs (50%), Wants (30%), and Investments (20%).
170. **Home Loan Prepayment vs DCA Calculator**
    - *Cause:* Blindly prepaying mortgages without comparing against historical equity returns.
    - *Fix:* Contrast guaranteed mortgage interest savings against long-term S&P 500 DCA compounding.
171. **Monthly Dividend Income Planner**
    - *Cause:* Vague retirement income goals without required capital calculations.
    - *Fix:* Compute exact capital required to generate target monthly dividends (e.g., ฿10,000/mo at 5% yield).
172. **Market Holiday Calendar Synchronization**
    - *Cause:* Trading systems attempting to fetch data during Thai and US public holidays.
    - *Fix:* Incorporate official holiday calendars for SET, NYSE, and Nasdaq.
173. **Paotang Government Bond Guide**
    - *Cause:* Beginners unaware of how to purchase risk-free government savings bonds.
    - *Fix:* Provide step-by-step guides for purchasing bonds via Paotang or commercial banks.
174. **Safe Broker Selection Checklist**
    - *Cause:* Falling victim to unregulated offshore CFD brokers.
    - *Fix:* Enforce strict checklists verifying SEC Thailand or international Tier-1 regulation.
175. **Flexible Starting Capital Selector**
    - *Cause:* Forcing users to test simulations with unrealistic capital amounts.
    - *Fix:* Provide 1-click starting capital presets (`฿1k`, `฿10k`, `฿100k`, `฿1M`).
176. **Crypto Tax Exemption Rules (Thai Exchanges)**
    - *Cause:* Misunderstanding VAT exemptions for crypto trades executed on licensed Thai exchanges.
    - *Fix:* Clarify 7% VAT exemption on crypto trades through SEC-regulated local platforms.
177. **FX Hedged vs Unhedged Cost Drag**
    - *Cause:* Overlooking the interest rate differential drag inherent in currency hedging.
    - *Fix:* Explicitly illustrate the 1.5%–2.5% annual carry cost of hedged foreign funds.
178. **Dividend Tax Credit (Section 47bis)**
    - *Cause:* Failing to claim Thai domestic dividend tax credits (Imputation system).
    - *Fix:* Explain tax credit calculation mechanics for local Thai stock dividends.
179. **Retirement PVD (Provident Fund) Matching**
    - *Cause:* Not maximizing employer PVD matching contributions.
    - *Fix:* Highlight PVD matching as an immediate 50%–100% risk-free return.
180. **Inheritance and Gift Tax Thresholds**
    - *Cause:* Unaware of Thai inheritance tax exemptions and thresholds.
    - *Fix:* Summarize legal tax-free gift and inheritance limits in financial planning summaries.

---

## Category 10: Security, Reliability & Institutional AI Audit (Items 181–200)
181. **Privacy PIN Hash Security**
    - *Cause:* Storing plaintext PIN numbers in browser storage.
    - *Fix:* Hash 4-digit PINs using `SHA-256` with salt before saving to `localStorage`.
182. **Hide Balance Mode Masking**
    - *Cause:* Sensitive financial figures visible to bystanders.
    - *Fix:* Instant masking of all monetary values with `฿•••,•••`.
183. **LocalStorage Quota Exhaustion Guard**
    - *Cause:* Unchecked data growth exceeding the 5MB browser storage limit.
    - *Fix:* Monitor quota usage and automatically prune historical logs when approaching limits.
184. **Data Freshness Watchdog**
    - *Cause:* Stale JSON feeds failing silently without user notification.
    - *Fix:* Display warning banners if data timestamps exceed 24 hours.
185. **Inline Unit-Test Verification Runner**
    - *Cause:* Code updates introducing silent mathematical regressions.
    - *Fix:* Execute automated unit tests for Kelly, ATR, and Gold formulas on startup.
186. **Live WebSocket Auto-Reconnect Exponential Backoff**
    - *Cause:* Infinite rapid reconnection attempts overloading server endpoints.
    - *Fix:* Implement exponential backoff delays (2s, 4s, 8s, 16s).
187. **Audit Log Viewer Transparency**
    - *Cause:* Black-box system behavior preventing user trust and verification.
    - *Fix:* Provide transparent telemetry audit log viewers across all advanced modules.
188. **Meta-Labeling Secondary Model Calibration**
    - *Cause:* Primary indicator signals generating excessive false positives.
    - *Fix:* Couple primary signals with secondary ML probability filters.
189. **Triple-Barrier Time-Stop Enforcement**
    - *Cause:* Trades lingering indefinitely when momentum stalls.
    - *Fix:* Force position liquidation when maximum holding bars are reached.
190. **Deflated Sharpe Ratio (DSR) Multiple Testing Correction**
    - *Cause:* False confidence from backtesting multiple parameter combinations.
    - *Fix:* Adjust Sharpe performance thresholds upward based on total trials conducted.
191. **Multi-Armed Bandit Thompson Sampling Adaptation**
    - *Cause:* Static capital allocation across shifting market regimes.
    - *Fix:* Dynamically shift strategy weights using Bayesian posterior sampling.
192. **Shannon's Demon Volatility Harvesting Validation**
    - *Cause:* Ignoring rebalancing premiums in oscillating portfolios.
    - *Fix:* Systematically harvest volatility gains through disciplined rebalancing.
193. **Volatility Targeting Risk Normalization**
    - *Cause:* Portfolio risk expanding uncontrollably during volatility spikes.
    - *Fix:* Scale exposure inversely to realized annualized volatility.
194. **Funding Rate Arbitrage Margin Safety**
    - *Cause:* Liquidation risks during extreme perpetual futures basis blowouts.
    - *Fix:* Maintain conservative leverage limits on delta-neutral carry trades.
195. **Modular JS Engine Architecture**
    - *Cause:* Monolithic script files becoming unmaintainable and slow to load.
    - *Fix:* Modularize codebase into clean external engines (`alina-quant-suite.js`, `alina-markets-invest.js`, `alina-news-research.js`, `alina-ux-ops.js`, `alina-autopilot.js`, `alina-twin-lab.js`, `alina-quant-experiments.js`, `alina-institutional-ai-audit.js`).
196. **Service Worker Cache Versioning Sync**
    - *Cause:* PWA users serving outdated cached assets after code updates.
    - *Fix:* Increment Service Worker cache version (`alina-pwa-v21`) and update shell asset lists.
197. **Root-Cause Forensics Attribution**
    - *Cause:* Generic loss attribution without identifying specific market failure modes.
    - *Fix:* Categorize every trade loss into specific root-cause buckets (Whipsaw, Counter-Trend, MAE stop-out, ETD giveback).
198. **Automated Self-Repairing Rollback Mechanism**
    - *Cause:* Failed parameter optimizations permanently degrading strategy performance.
    - *Fix:* Automatically roll back parameter adjustments when equity curves underperform control baselines.
199. **Zero-Secret Hardcoding Protection**
    - *Cause:* Accidental exposure of API keys or credentials in client-side code.
    - *Fix:* Restrict all API integrations to server-side proxies or client-side public endpoints with zero secret storage.
200. **Comprehensive Smoke Test Suite Verification**
    - *Cause:* Unverified code deployments in production environments.
    - *Fix:* Enforce automated pre-flight checks (`smoke_test.py --deep`, `data_health_audit.py`, `compile_applet`, `lint_applet`).
