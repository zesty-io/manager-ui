const options = { timeout: 20_000 };
const forceClick = { force: true };

// Fires a paste event carrying `html` on the TinyMCE iframe body
const pasteHtml = (html) =>
  cy.iframe("#wysiwyg_basic_ifr").then(($body) => {
    const body = $body[0];
    const win = body.ownerDocument.defaultView;
    const data = new win.DataTransfer();
    data.setData("text/html", html);
    data.setData("text/plain", "");
    body.dispatchEvent(
      new win.ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      })
    );
  });

const clearEditor = () =>
  cy
    .iframe("#wysiwyg_basic_ifr")
    .should("be.visible")
    .click()
    .type("{selectall}{backspace}");

describe("WYSIWYG: Google Docs paste cleanup", () => {
  before(() => {
    cy.task("seed:content", "fixtures/content.json").then(
      ({ model, items }) => {
        Cypress.env("modelZUID", model?.ZUID);
        Cypress.env("itemZUID", items[0]?.meta?.ZUID);
      }
    );
    cy.waitOn("/v1/content/models*", () => {
      cy.visit(
        `/content/${Cypress.env("modelZUID")}/${Cypress.env("itemZUID")}`
      );
    });
    cy.getBySelector("DuoModeToggle").click(forceClick);
  });

  beforeEach(() => {
    clearEditor();
  });

  it("removes only the markup Docs injects", () => {
    cy.fixture("google-docs-paste.html").then((html) => {
      pasteHtml(html);
    });

    cy.iframe("#wysiwyg_basic_ifr", options).should(($body) => {
      const body = $body[0];
      expect(body.querySelector("h2")?.textContent).to.eq("Pasted heading");
      expect(body.querySelectorAll("li")).to.have.length(2);
      expect(body.querySelectorAll("li > p")).to.have.length(0);
    });
  });

  it("trims blank lines at the start and end only", () => {
    cy.fixture("google-docs-paste.html").then((html) => {
      pasteHtml(html);
    });

    cy.iframe("#wysiwyg_basic_ifr", options).should(($body) => {
      const body = $body[0];
      expect(body.firstElementChild?.nodeName).to.eq("H2");
      expect(body.lastElementChild?.textContent).to.include("After blank");
      // Blank lines and the <br> the author typed in between are kept
      expect(
        body.querySelectorAll("p:empty, p > br:only-child")
      ).to.have.length.at.least(2);
      const typed = Array.from(body.querySelectorAll("p")).find((p) =>
        p.textContent?.includes("After blank")
      );
      expect(typed?.querySelector("br")).to.not.eq(null);
    });
  });

  it("keeps edge blocks that look blank but hold content", () => {
    cy.fixture("google-docs-paste-keep-content.html").then((html) => {
      pasteHtml(html);
    });

    cy.iframe("#wysiwyg_basic_ifr", options).should(($body) => {
      const body = $body[0];
      // An image-only first block and a linked-image-only last block are content
      expect(body.firstElementChild?.nodeName).to.eq("H2");
      expect(body.firstElementChild?.querySelector("img")).to.not.eq(null);
      expect(body.lastElementChild?.querySelector("a > img")).to.not.eq(null);
      // Formatting tags with text, and <p> outside a <li>, are untouched
      expect(body.querySelector("p > b")?.textContent).to.eq("Bold only");
      expect(body.querySelectorAll("p")).to.have.length(3);
    });
  });

  it("leaves pastes without the Docs guid alone", () => {
    cy.fixture("google-docs-paste.html").then((html) => {
      pasteHtml(html.replace("docs-internal-guid-", "not-docs-"));
    });

    cy.iframe("#wysiwyg_basic_ifr", options).should(($body) => {
      expect($body[0].querySelectorAll("li > p")).to.have.length(2);
    });
  });

  it("leaves pastes that only mention the guid in text alone", () => {
    pasteHtml(
      "<p>Ticket #docs-internal-guid-9999 filed</p><ul><li><p>Alpha</p></li></ul>"
    );

    cy.iframe("#wysiwyg_basic_ifr", options).should(($body) => {
      expect($body[0].querySelectorAll("li > p")).to.have.length(1);
    });
  });
});
