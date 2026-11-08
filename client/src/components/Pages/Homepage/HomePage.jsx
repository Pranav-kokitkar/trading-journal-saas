import React from "react";
import styles from "./Homepage.module.css";
import { Link } from "react-router-dom";
import { Navbar } from "../../Layout/Navbar";
import { Footer } from "../../Layout/Footer";
import { Seo } from "../../Seo";

export const HomePage =()=> {
  return (
    <div className={styles.container}>
      <Seo page="home" />
      <Navbar/>

      <main className={styles.hero}>
        <h1 className={styles.title}>
          We don’t just track trades. We <span>eliminate your worst ones.</span>
        </h1>

        <p className={styles.mutedLine}>
          Your edge isn’t adding more trades — it’s removing bad ones.
        </p>
        <p className={styles.mutedLine}>
          Kyros Journal is a trading journal that helps you record trades, use trade analysis to understand trading performance, identify recurring mistakes, and improve your strategies.
        </p>

        <div className={styles.cta}>
          <Link to="/register" className={styles.primaryBtn}>
            Start Building Your Edge
          </Link>
          <Link to="/login" className={styles.secondaryBtn}>
            Login
          </Link>
        </div>
      </main>

      <section className={styles.contentSection}>
        <section className={styles.problemSection}>
          <div className={styles.sectionIntro}>
            <p className={styles.eyebrow}>The problem</p>
            <h2 className={styles.sectionTitle}>
              More trades don&apos;t necessarily mean better trading.
            </h2>
            <p className={styles.sectionText}>
              Without a deliberate review process, trading decisions disappear
              into a stream of entries and exits.
            </p>
          </div>
          <div className={styles.problemList}>
            <article className={styles.problemItem}>
              <span className={styles.problemMarker}>01</span>
              <div>
                <h3>Decisions go unreviewed</h3>
                <p>It is easy to take the next trade without examining the last one.</p>
              </div>
            </article>
            <article className={styles.problemItem}>
              <span className={styles.problemMarker}>02</span>
              <div>
                <h3>Mistakes become familiar</h3>
                <p>Recurring errors stay invisible when your history is scattered.</p>
              </div>
            </article>
            <article className={styles.problemItem}>
              <span className={styles.problemMarker}>03</span>
              <div>
                <h3>Patterns stay theoretical</h3>
                <p>Data only helps when it changes how you approach the next setup.</p>
              </div>
            </article>
          </div>
        </section>

        <section className={styles.feedbackSection}>
          <div className={styles.sectionIntro}>
            <p className={styles.eyebrow}>The feedback loop</p>
            <h2 className={styles.sectionTitle}>
              Your trading history should teach you something.
            </h2>
            <p className={styles.sectionText}>
              Kyros Journal turns each review into context for the next
              decision, so your process can evolve with evidence.
            </p>
          </div>
          <div className={styles.loopVisual} aria-label="Kyros Journal trading feedback loop">
            <div className={styles.loopLine} />
            <div className={styles.loopStep}>
              <span>01</span>
              <strong>Record</strong>
              <small>Capture the trade and your reasoning.</small>
            </div>
            <div className={styles.loopStep}>
              <span>02</span>
              <strong>Review</strong>
              <small>Look back at what actually happened.</small>
            </div>
            <div className={styles.loopStep}>
              <span>03</span>
              <strong>Learn</strong>
              <small>Turn repeated signals into useful context.</small>
            </div>
            <div className={styles.loopStep}>
              <span>04</span>
              <strong>Decide</strong>
              <small>Bring that context into the next setup.</small>
            </div>
          </div>
        </section>

        <section className={styles.workflowSection}>
          <div className={styles.sectionIntro}>
            <p className={styles.eyebrow}>A clearer process</p>
            <h2 className={styles.sectionTitle}>How Kyros Journal works.</h2>
          </div>
          <div className={styles.workflow}>
            <div className={styles.workflowRail} />
            {[
              ["01", "Record", "Capture your trades and the reasoning behind them while the decisions are fresh."],
              ["02", "Analyze", "Review performance in context instead of relying on memory or isolated outcomes."],
              ["03", "Identify", "Find recurring strengths, weaknesses, and patterns across your trading history."],
              ["04", "Refine", "Use historical evidence to improve the process behind your next decision."],
            ].map(([number, title, description]) => (
              <article className={styles.workflowStep} key={number}>
                <span className={styles.workflowNumber}>{number}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className={styles.showcaseSection}>
          <div className={styles.showcaseCopy}>
            <p className={styles.eyebrow}>A glimpse inside</p>
            <h2 className={styles.sectionTitle}>See the decisions behind the data.</h2>
            <p className={styles.sectionText}>
              Bring your journal, performance context, and recurring patterns
              into one place built for thoughtful review.
            </p>
            <Link to="/features" className={styles.secondaryBtn}>
              Explore Features
            </Link>
          </div>
          <div className={styles.showcaseFrame}>
            <img
              src="/features/dashboard.png"
              alt="Kyros Journal trading dashboard with performance overview"
              loading="lazy"
            />
          </div>
        </section>

        <section className={styles.finalCtaSection}>
          <p className={styles.eyebrow}>Build a better review habit</p>
          <h2 className={styles.finalCtaTitle}>
            Stop guessing. <span>Start understanding your trading.</span>
          </h2>
          <p className={styles.finalCtaText}>
            Record what happened, review why it happened, and make your next
            decision with more context.
          </p>
          <div className={styles.cta}>
            <Link to="/register" className={styles.primaryBtn}>
              Start Free
            </Link>
            <Link to="/features" className={styles.secondaryBtn}>
              Explore Features
            </Link>
          </div>
        </section>
      </section>

      <Footer/>
    </div>
  );
}
