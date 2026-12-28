import { API_ENDPOINTS } from "../../support/api";

function cleanAllHeadTags() {
  cy.apiRequest({
    url: `${API_ENDPOINTS.devInstance}/web/headtags`,
  }).then(({ data }) => {
    (data || []).forEach((tag) => {
      cy.apiRequest({
        url: `${API_ENDPOINTS.devInstance}/web/headtags/${tag.ZUID}`,
        method: "DELETE",
      });
    });
  });
}

function selectDraftType(type) {
  cy.getBySelector("newTagCard")
    .last()
    .find(".MuiSelect-select")
    .click({ force: true });

  cy.get("[role=presentation]")
    .last()
    .find(`[data-value="${type}"]`)
    .click({ force: true });
}

describe("Head Tags", () => {
  before(() => {
    cleanAllHeadTags();
    cy.task("seed:content", "fixtures/item.json").then(
      ({ model, fields, items }) => {
        Cypress.env("modelZUID", model?.ZUID);
        Cypress.env("itemZUID", items[0]?.meta?.ZUID);
      }
    );
  });

  after(() => {
    cleanAllHeadTags();
  });
  it("creates and deletes new head tag", () => {
    cy.intercept("GET", "**/v1/web/headtags").as("getHeadtags");

    cy.visit(
      `/content/${Cypress.env("modelZUID")}/${Cypress.env("itemZUID")}/head`
    );

    cy.wait("@getHeadtags");

    cy.contains("Create Head Tag").should("exist").should("be.enabled").click();

    selectDraftType("script");

    cy.getBySelector("newTagCard")
      .last()
      .contains("Value")
      .parent()
      .find("input")
      .clear()
      .type("Changing the value of content");

    cy.getBySelector("newTagCard")
      .last()
      .contains("Attribute")
      .parent()
      .find("input")
      .clear()
      .type("newAttr");

    cy.getBySelector("head-tag-attribute-src")
      .find("input")
      .last()
      .type("https://example.com/test.js");

    // Saves Head Tag
    cy.getBySelector("newTagCard").last().find("#SaveItemButton").click();
    cy.contains("New head tag created");
    cy.get("[data-cy=newTagCard]").should("not.exist");

    // Deletes Head Tag
    cy.getBySelector("tagCard")
      .last()
      .contains("Delete Head Tag")
      .invoke("show")
      .click();

    cy.get("[data-cy=tagCard]").should("not.exist");
  });

  it("disables create until a script or link draft has its URL", () => {
    cy.intercept("GET", "**/v1/web/headtags").as("getHeadtags");

    cy.visit(
      `/content/${Cypress.env("modelZUID")}/${Cypress.env("itemZUID")}/head`
    );

    cy.wait("@getHeadtags");

    cy.getBySelector("CreateHeadTag").click();

    [
      { type: "script", attribute: "src" },
      { type: "link", attribute: "href" },
    ].forEach(({ type, attribute }) => {
      selectDraftType(type);

      cy.getBySelector(`head-tag-attribute-${attribute}`).should("exist");
      cy.getBySelector("newTagCard")
        .find("#SaveItemButton")
        .should("be.disabled");

      cy.getBySelector(`head-tag-attribute-${attribute}`)
        .find("input")
        .last()
        .type("https://example.com/asset");
      cy.getBySelector("newTagCard")
        .find("#SaveItemButton")
        .should("be.enabled");
    });
  });

  it("updates an existing head tag", () => {
    cy.intercept("GET", "**/v1/web/headtags").as("getHeadtags");
    cy.intercept("PUT", "**/v1/web/headtags/*").as("updateHeadtag");

    cy.visit(
      `/content/${Cypress.env("modelZUID")}/${Cypress.env("itemZUID")}/head`
    );

    cy.wait("@getHeadtags");

    cy.getBySelector("CreateHeadTag").click();

    cy.getBySelector("newTagCard")
      .last()
      .contains("Value")
      .parent()
      .find("input")
      .clear()
      .type("original content");

    cy.getBySelector("newTagCard").last().find("#SaveItemButton").click();
    cy.contains("New head tag created");
    cy.getBySelector("newTagCard").should("not.exist");

    cy.getBySelector("tagCard")
      .last()
      .contains("Value")
      .parent()
      .find("input")
      .clear()
      .type("updated content");

    cy.getBySelector("tagCard").last().find("#SaveItemButton").click();

    cy.wait("@updateHeadtag").then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.attributes).to.include({
        content: "updated content",
      });
    });
    cy.contains("Successfully updated head tag");
    cy.getBySelector("tagCard").should("have.length", 1);
  });
});
