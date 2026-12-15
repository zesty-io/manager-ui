import { API_ENDPOINTS } from "../../support/api";

const CypressTestBlock = "Cypress Test Block";
const CypressTestVariant = "Cypress Test Variant";

const TIMEOUT = {
  timeout: 15_000,
};

describe("All Blocks Tests", () => {
  before(() => {
    deleteTestDataModels();
    cy.visit("/blocks");
  });

  after(() => {
    deleteTestDataModels();
  });

  it("should show and traverse onboarding flow", () => {
    cy.getBySelector("onboarding-dialog").should("be.visible");
    const totalSteps = 3;
    for (let i = 0; i < totalSteps; i++) {
      cy.getBySelector("onboarding-next-button").click(TIMEOUT);
    }
    cy.getBySelector("onboarding-dialog").should("not.exist");
  });

  // Skiped since starter blocks are introduced.
  it.skip("creates new block with default values", () => {
    cy.getBySelector("create-block-button", TIMEOUT).click(TIMEOUT);
    cy.getBySelector("create-model-display-name-input", TIMEOUT).type(
      CypressTestBlock
    );
    cy.getBySelector("create-model-submit-button", TIMEOUT).click();
    cy.contains(CypressTestBlock, TIMEOUT).should("exist");
    cy.visit("/schema");
    cy.contains(CypressTestBlock).click(TIMEOUT);
    cy.getBySelector("AddFieldBtn").click(TIMEOUT);
    cy.contains("Single Line Text").click();
    cy.getBySelector("FieldFormInput_label").type("Foo");
    cy.getBySelector("RulesTabBtn").click();
    cy.getBySelector("DefaultValueCheckbox").click();
    cy.getBySelector("DefaultValueInput").type("Default Foo");
    cy.getBySelector("FieldFormAddFieldBtn").click();
    cy.visit("/blocks");
  });

  it("creates new block with default values", () => {
    cy.visit("/blocks");
    cy.get('[data-cy="create_new_content_item"]').click();
    cy.get('[data-cy="starter-block-card"]:eq(1)').click();
    cy.get('[data-cy="select-block-type-next-button"]').click();
    cy.get('[data-cy="starter-block-form-label"] input')
      .clear()
      .type(CypressTestBlock);
    cy.intercept("POST", "/v1/content/models").as("createModel");
    cy.get('[data-cy="starter-block-form-submit"]').click();
    cy.wait("@createModel");
    cy.visit("/blocks");
  });

  it("searches for a block", () => {
    cy.getBySelector("search-blocks-input").type(CypressTestBlock);
    cy.contains(CypressTestBlock).should("exist");
  });

  it("shows no results when no blocks are found", () => {
    cy.getBySelector("search-blocks-input").find("input").clear();
    cy.getBySelector("search-blocks-input").type("Non Existent Block");
    cy.contains(
      'Your search "Non Existent Block" could not find any results'
    ).should("exist");
  });

  it("navigates to block detail page", () => {
    cy.visit("/blocks");
    cy.contains(CypressTestBlock, TIMEOUT).click();
    cy.contains("Start Creating Variants Now", TIMEOUT).should("exist");
  });

  it("creates a variant with default values", () => {
    cy.visit("/blocks");
    cy.contains(CypressTestBlock).click(TIMEOUT);
    cy.getBySelector("create-variant-button").click();
    cy.getBySelector("variant-name-input").type(CypressTestVariant);
    cy.getBySelector("create-variant-confirm-button").click();
    cy.contains(new RegExp(`${CypressTestBlock}:\\s*${CypressTestVariant}`), {
      timeout: 15_000,
    }).should("exist");
  });

  it("creates a variant with no variant name", () => {
    cy.visit("/blocks");
    cy.contains(CypressTestBlock).click(TIMEOUT);
    cy.getBySelector("create-variant-button-header").click();
    cy.getBySelector("variant-name-input").clear();
    cy.getBySelector("create-variant-confirm-button").click();
    cy.contains(new RegExp(`${CypressTestBlock}:\\s*`), {
      timeout: 15_000,
    }).should("exist");
    cy.contains(CypressTestBlock).click(TIMEOUT);
    cy.getBySelector("block-variant-card").should("have.length", 2);
  });
});

function deleteTestDataModels() {
  cy.apiRequest({
    url: `${API_ENDPOINTS.devInstance}/content/models`,
  }).then((response) => {
    response?.data
      ?.filter((resData) =>
        [CypressTestBlock, CypressTestVariant].includes(resData?.label)
      )
      .forEach((forDelete) => {
        cy.apiRequest({
          url: `${API_ENDPOINTS.devInstance}/content/models/${forDelete.ZUID}`,
          method: "DELETE",
        });
      });
  });
}
