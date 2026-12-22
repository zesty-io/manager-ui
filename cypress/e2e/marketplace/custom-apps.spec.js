import { v4 as uuidv4 } from "uuid";

// The instance ZUID the app itself derives from the hostname
// (src/utility/instanceZUID.js) — used to assert the session handshake
// payload without hardcoding the dev instance's ZUID a second time.
const INSTANCE_ZUID = new URL(Cypress.config("baseUrl")).hostname.split(".")[0];

const APP_ZUID = `8-marketplace-test-app-${uuidv4()}`;
const APP_URL = `${Cypress.config("baseUrl")}marketplace-test-app.html`;
const NOT_INSTALLED_ZUID = `8-marketplace-not-installed-${uuidv4()}`;
// LoadApp wraps this app's iframe in withDAM (CustomApp.js).
const FREESTYLE_ZUID = "80-d8abaff6ef-wxs830";

// The stubbed app document collects every message it receives and reports them
// to the parent once, 500ms after the first. Every handshake for one iframe
// load is posted in the same load dispatch, so the batch is the final count
// and "exactly one" cannot pass on a snapshot taken before a second arrives.
const HANDSHAKE_APP = `<html><body>Marketplace test app<script>
  const handshakes = [];
  window.addEventListener("message", (e) => {
    handshakes.push(e.data);
    if (handshakes.length === 1) {
      setTimeout(() => window.parent.postMessage({ handshakes }, "*"), 500);
    }
  });
</script></body></html>`;

const collectHandshakes = (win) => {
  win.__handshakes = null;
  win.addEventListener("message", (e) => {
    if (e.data?.handshakes) win.__handshakes = e.data.handshakes;
  });
};

const stubAppFrame = () =>
  cy
    .intercept("GET", APP_URL, {
      statusCode: 200,
      headers: { "content-type": "text/html" },
      body: HANDSHAKE_APP,
    })
    .as("appFrame");

const assertOneHandshake = () =>
  cy.window().should((win) => {
    expect(win.__handshakes).to.have.length(1);

    const payload = win.__handshakes[0];
    expect(payload.source).to.eq("zesty");
    expect(payload.instance.ZUID).to.eq(INSTANCE_ZUID);
  });

describe("Marketplace custom apps", () => {
  beforeEach(() => {
    cy.login();
    cy.blockLock();
    cy.blockAnnouncements();

    // Stub the two requests fetchInstalledApps makes (src/shell/store/apps.js)
    // so the spec never depends on a real third-party app being installed on
    // the dev instance.
    cy.intercept(
      "GET",
      `${Cypress.env("API_ACCOUNTS")}/instances/*/app-installs`,
      {
        statusCode: 200,
        body: { data: [{ appZUID: APP_ZUID }] },
      }
    ).as("appInstalls");

    cy.intercept("GET", `${Cypress.env("API_ACCOUNTS")}/apps/${APP_ZUID}`, {
      statusCode: 200,
      body: {
        data: {
          ZUID: APP_ZUID,
          label: "Marketplace Test App",
          url: APP_URL,
        },
      },
    }).as("appInfo");
  });

  it("renders the installed app in an iframe and sends the session handshake", () => {
    stubAppFrame();

    cy.visit(`/apps/${APP_ZUID}`, { onBeforeLoad: collectHandshakes });
    cy.wait(["@appInstalls", "@appInfo", "@appFrame"]);

    cy.get(`iframe[src="${APP_URL}"]`).should("exist");
    assertOneHandshake();
  });

  it("opens the installed app from the sidebar nav and sends one handshake", () => {
    stubAppFrame();

    // Start from the marketplace root so navigation to the app is driven by
    // the nav entry rather than a direct visit.
    cy.visit("/apps", { onBeforeLoad: collectHandshakes });
    cy.wait(["@appInstalls", "@appInfo"]);

    cy.getBySelector(`app-${APP_ZUID}`).click();

    cy.location("pathname").should("eq", `/apps/${APP_ZUID}`);
    cy.wait("@appFrame");
    cy.get(`iframe[src="${APP_URL}"]`).should("exist");
    assertOneHandshake();
  });

  it("sends one handshake to the Freestyle app", () => {
    cy.intercept(
      "GET",
      `${Cypress.env("API_ACCOUNTS")}/instances/*/app-installs`,
      {
        statusCode: 200,
        body: { data: [{ appZUID: FREESTYLE_ZUID }] },
      }
    ).as("appInstalls");
    cy.intercept(
      "GET",
      `${Cypress.env("API_ACCOUNTS")}/apps/${FREESTYLE_ZUID}`,
      {
        statusCode: 200,
        body: {
          data: {
            ZUID: FREESTYLE_ZUID,
            label: "Freestyle",
            url: APP_URL,
          },
        },
      }
    ).as("freestyleInfo");
    stubAppFrame();

    cy.visit(`/apps/${FREESTYLE_ZUID}`, { onBeforeLoad: collectHandshakes });
    cy.wait(["@appInstalls", "@freestyleInfo", "@appFrame"]);

    cy.get(`iframe[src="${APP_URL}"]`).should("exist");
    assertOneHandshake();
  });

  it("shows the not found state for an app that is not installed", () => {
    cy.visit(`/apps/${NOT_INSTALLED_ZUID}`);
    cy.wait(["@appInstalls", "@appInfo"]);

    cy.getBySelector("NotFound").should("be.visible");
  });
});
