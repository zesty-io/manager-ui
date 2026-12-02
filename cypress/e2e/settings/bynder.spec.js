const BYNDER_SCRIPT_GLOB = "https://ucv.bynder.com/**";

// Stubbed because dev is synced nightly from prod, so a missing portal URL can't be seeded
const stubSettings = (settings) => {
  cy.intercept("GET", "**/env/settings", {
    statusCode: 200,
    body: { data: settings },
  }).as("getSettings");
};

// testIsolation is off, so clear stale Bynder session keys before the app mounts
const visitBynder = () =>
  cy.visit("/settings/instance/bynder", {
    onBeforeLoad: (win) => {
      win.localStorage.removeItem("cvad");
      win.localStorage.removeItem("cvrt");
    },
  });

describe("Bynder script lazy loading", () => {
  it("does not request the Bynder script on page load", () => {
    cy.intercept("GET", BYNDER_SCRIPT_GLOB, { forceNetworkError: true }).as(
      "bynderScript"
    );
    cy.visit("/settings/instance/bynder");
    cy.contains("Bynder").should("exist");
    cy.document().then((doc) => {
      expect(
        doc.querySelectorAll('script[src*="ucv.bynder.com"]')
      ).to.have.length(0);
    });
    cy.get("@bynderScript.all").should("have.length", 0);
  });

  it("shows an error notification and injects one script per attempt when loading fails", () => {
    cy.intercept("GET", BYNDER_SCRIPT_GLOB, { forceNetworkError: true }).as(
      "bynderScript"
    );
    stubSettings([]);
    visitBynder();

    // Double click before the load settles: only one script is injected
    cy.getBySelector("BynderConnectButton").dblclick();

    cy.getBySelector("toast").should(
      "contain.text",
      "Unable to load Bynder. Please check your connection and try again."
    );
    cy.get("@bynderScript.all").should("have.length", 1);
    // Failed tag is cleaned up so a retry can inject again
    cy.document().then((doc) => {
      expect(
        doc.querySelectorAll('script[src*="ucv.bynder.com"]')
      ).to.have.length(0);
    });
  });
});

describe("Settings: Bynder", () => {
  it("opens the compact view when no portal url is set", () => {
    stubSettings([]);
    visitBynder();
    cy.wait("@getSettings");
    cy.getBySelector("BynderConnectButton").click();
    cy.get("[data-test-id='CompactViewContainer']").should("exist");
  });

  it("opens the compact view when a portal url is already set", () => {
    stubSettings([
      {
        ZUID: "29-0000-0000",
        category: "bynder",
        key: "bynder_portal_url",
        keyFriendly: "Bynder Portal URL",
        value: "example.bynder.com",
        dataType: "text",
      },
    ]);
    visitBynder();
    cy.wait("@getSettings");
    cy.getBySelector("BynderConnectButton").click();
    cy.get("[data-test-id='CompactViewContainer']").should("exist");
  });
});
