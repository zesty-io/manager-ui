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
