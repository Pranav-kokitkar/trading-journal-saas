export const SITE_URL = "https://kyrosjournal.dev";
export const SITE_NAME = "Kyros Journal";

export const pageMetadata = {
  home: {
    title: "Kyros Journal | Trading Journal & Trade Analysis",
    description:
      "Kyros Journal helps traders record trades, analyze performance, identify losing patterns, and refine their trading strategies.",
    path: "/",
    indexable: true,
    structuredData: true,
  },
  features: {
    title: "Features | Kyros Journal",
    description:
      "Explore Kyros Journal features for recording trades, analyzing performance, managing strategies, tracking rules, and reviewing your trading decisions.",
    path: "/features",
    indexable: true,
  },
  pricing: {
    title: "Pricing | Kyros Journal",
    description:
      "Compare Kyros Journal plans and choose the workspace that fits your trading review process.",
    path: "/pricing",
    indexable: true,
  },
  contact: {
    title: "Contact Kyros Journal | Trading Journal Support",
    description:
      "Contact Kyros Journal for help with your trading journal, trade analysis, and account experience.",
    path: "/contact",
    indexable: true,
  },
  register: {
    title: "Create Your Trading Journal | Kyros Journal",
    description:
      "Create a Kyros Journal account to record trades, review performance, and build a better trading process.",
    path: "/register",
    indexable: false,
  },
  login: {
    title: "Log In | Kyros Journal",
    description:
      "Log in to your Kyros Journal account to review trades and analyze your trading performance.",
    path: "/login",
    indexable: false,
  },
  private: {
    title: "Kyros Journal",
    description: "Private Kyros Journal workspace.",
    path: "/",
    indexable: false,
  },
};

export const structuredData = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    logo: `${SITE_URL}/favicon2.ico`,
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    alternateName: "KyrosJournal",
    url: `${SITE_URL}/`,
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${SITE_URL}/`,
    description:
      "A web-based trading journal for recording trades, analyzing performance, and refining trading strategies.",
  },
];
