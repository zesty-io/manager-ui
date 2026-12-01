import { API_ENDPOINTS } from "../../support/api";

// The template and item / variant dropdowns in the Studio header (#4503).
describe("Studio Navigation", () => {
  let pageset = null;
  let pages = [];
  let block = null;
  let variants = [];
  let emptyModel = null;
  let singlePage = null;
  let singlePageItem = null;

  const pathOf = (item) => `/${item.web.pathPart}/`;
  const optionsInOrder = (prefix) =>
    cy
      .get(`[data-cy^="${prefix}-"]`)
      .then(($options) =>
        Cypress._.map($options, (option) =>
          option.getAttribute("data-cy").replace(`${prefix}-`, "")
        )
      );

  const pickTemplate = (model) => {
    cy.getBySelector("StudioTemplateSelectInput").clear().type(model.label);
    cy.getBySelector(`StudioTemplateOption-${model.ZUID}`).click();
  };

  // Item creation ignores `meta.sort`, so each item list response carries the
  // fixture's sorts, returned in reverse order with nulls first.
  const stubFixtureSorts = (model, items) => {
    const sortByZUID = Object.fromEntries(
      items.map((item) => [item.meta.ZUID, item.fixtureSort])
    );
    const route = {
      method: "GET",
      pathname: `/v1/content/models/${model.ZUID}/items`,
    };
    cy.intercept(route, (req) => {
      // A 304 carries no body to rewrite.
      delete req.headers["if-none-match"];
      req.continue((res) => {
        if (!Array.isArray(res.body?.data)) return;
        res.body.data = res.body.data
          .map((item) => ({
            ...item,
            meta: {
              ...item.meta,
              sort:
                item.meta.ZUID in sortByZUID
                  ? sortByZUID[item.meta.ZUID]
                  : item.meta.sort,
            },
          }))
          .sort((a, b) => {
            if (a.meta.sort === null) return -1;
            if (b.meta.sort === null) return 1;
            return b.meta.sort - a.meta.sort;
          });
      });
    });
  };

  // Seeded items come back in fixture order but without the fixture's sort
  // (it reads back null), so carry it over by index.
  const seed = (fixture) =>
    cy.task("seed:content", `fixtures/${fixture}`).then((seeded) =>
      cy.fixture(fixture).then((json) => ({
        ...seeded,
        items: seeded.items.map((item, index) => ({
          ...item,
          fixtureSort: json.items[index].meta.sort,
        })),
      }))
    );

  before(() => {
    seed("studio-navigation-pageset.json").then(({ model, items }) => {
      pageset = model;
      pages = items;
    });
    seed("studio-navigation-block.json").then(({ model, items }) => {
      block = model;
      variants = items;
    });
    seed("studio-navigation-empty.json").then(({ model }) => {
      emptyModel = model;
    });
    seed("studio-navigation-single.json").then(({ model, items }) => {
      singlePage = model;
      [singlePageItem] = items;
    });
  });

  after(() => {
    [pageset, block, emptyModel, singlePage]
      .filter(Boolean)
      .forEach((model) => cy.deleteModel(model.ZUID));
  });

  beforeEach(() => {
    // Staff keep the mode toggle, which block previews must disable.
    cy.stubStaffUser();
    stubFixtureSorts(pageset, pages);
    stubFixtureSorts(block, variants);
    cy.waitOn("/v1/content/models**", () => {
      cy.visitStudio(pathOf(pages[0]));
    });
    // Wait for the page to resolve: until it does the template dropdown is
    // empty, and its value arriving mid-type resets what a test typed.
    cy.getBySelector("StudioResourceSelectInput", { timeout: 30000 }).should(
      "have.value",
      pages[0].web.metaTitle
    );
  });

  it("lists single-page, multi-page and block models but not datasets", () => {
    cy.getBySelector("StudioTemplateSelectInput").clear().type(pageset.label);
    cy.getBySelector(`StudioTemplateOption-${pageset.ZUID}`).should("exist");

    cy.getBySelector("StudioTemplateSelectInput").clear().type(block.label);
    cy.getBySelector(`StudioTemplateOption-${block.ZUID}`).should("exist");

    cy.apiRequest({ url: `${API_ENDPOINTS.devInstance}/content/models` }).then(
      ({ data: models }) => {
        const dataset = models.find((model) => model.type === "dataset");
        expect(dataset, "a dataset model on the instance").to.exist;
        cy.getBySelector("StudioTemplateSelectInput")
          .clear()
          .type(dataset.label);
        cy.getBySelector(`StudioTemplateOption-${dataset.ZUID}`).should(
          "not.exist"
        );
      }
    );
  });

  it("shows the rendered page's model and item after a ?path= load", () => {
    cy.getBySelector("StudioTemplateSelectInput", { timeout: 30000 }).should(
      "have.value",
      pageset.label
    );
    cy.getBySelector("StudioResourceSelectInput").should(
      "have.value",
      pages[0].web.metaTitle
    );
  });

  it("renders a multi-page model's first item by sort order", () => {
    // Start from the block, so choosing the multi-page model is a real switch.
    pickTemplate(block);
    cy.location("search").should("include", `block=${block.ZUID}`);

    pickTemplate(pageset);
    // pages[1] carries meta.sort 0.
    cy.location("search").should("eq", `?path=${pathOf(pages[1])}`);
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `${pathOf(pages[1])}?studio=bridge`);
    cy.getBySelector("StudioResourceSelectInput", { timeout: 30000 }).should(
      "have.value",
      pages[1].web.metaTitle
    );
  });

  it("lists a multi-page model's items in sort order and filters them", () => {
    cy.getBySelector("StudioResourceSelectInput").click();
    // pages[3] has no sort, so it comes last.
    optionsInOrder("StudioResourceOption").should("deep.equal", [
      pages[1].meta.ZUID,
      pages[2].meta.ZUID,
      pages[0].meta.ZUID,
      pages[3].meta.ZUID,
    ]);

    cy.getBySelector("StudioResourceSelectInput").clear().type("Nav Charlie");
    optionsInOrder("StudioResourceOption").should("deep.equal", [
      pages[2].meta.ZUID,
    ]);
    cy.getBySelector(`StudioResourceOption-${pages[2].meta.ZUID}`).click();

    cy.location("search").should("eq", `?path=${pathOf(pages[2])}`);
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `${pathOf(pages[2])}?studio=bridge`);
  });

  it("renders a single-page model's item", () => {
    pickTemplate(singlePage);

    cy.location("search").should("eq", `?path=${pathOf(singlePageItem)}`);
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `${pathOf(singlePageItem)}?studio=bridge`);
    cy.getBySelector("StudioTemplateSelectInput", { timeout: 30000 }).should(
      "have.value",
      singlePage.label
    );
    cy.getBySelector("StudioResourceSelect").should("not.exist");
  });

  it("loads a block variant straight from its URL", () => {
    cy.visit(`/studio?block=${block.ZUID}&variant=${variants[0].meta.ZUID}`);

    cy.getBySelector("StudioPreviewFrame", { timeout: 30000 })
      .should("have.attr", "src")
      .and(
        "include",
        `/-/block/${block.name}.html?variant=${variants[0].meta.ZUID}`
      );
    cy.getBySelector("StudioEmptyPanel").should("exist");
    cy.getBySelector("StudioTemplateSelectInput").should(
      "have.value",
      block.label
    );
    cy.getBySelector("StudioResourceSelectInput").should(
      "have.value",
      variants[0].web.metaTitle
    );

    cy.visit(`/studio?block=${block.ZUID}&variant=7-0000000000-000000`);
    cy.getBySelector("StudioBlockNotFound", { timeout: 30000 }).should(
      "be.visible"
    );
    cy.getBySelector("StudioPreviewFrame").should(
      "have.attr",
      "src",
      "about:blank"
    );
  });

  it("renders a block's first variant preview-only and switches variants", () => {
    pickTemplate(block);

    // variants[1] carries meta.sort 0.
    cy.location("search").should(
      "eq",
      `?block=${block.ZUID}&variant=${variants[1].meta.ZUID}`
    );
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and(
        "include",
        `/-/block/${block.name}.html?variant=${variants[1].meta.ZUID}`
      )
      .and("not.include", "studio=bridge");
    cy.getBySelector("StudioEmptyPanel").should("exist");
    cy.getBySelector("StudioSidePanel").should("not.exist");
    cy.getBySelector("StudioModeToggleOption-content").should("be.disabled");

    cy.getBySelector("StudioResourceSelectInput").should(
      "have.value",
      variants[1].web.metaTitle
    );
    cy.getBySelector("StudioResourceSelectInput").click();
    optionsInOrder("StudioResourceOption").should("deep.equal", [
      variants[1].meta.ZUID,
      variants[0].meta.ZUID,
    ]);
    cy.getBySelector(`StudioResourceOption-${variants[0].meta.ZUID}`).click();

    cy.location("search").should(
      "eq",
      `?block=${block.ZUID}&variant=${variants[0].meta.ZUID}`
    );
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `variant=${variants[0].meta.ZUID}`);

    // Back to a page: the path resolves again and editing returns.
    pickTemplate(pageset);
    cy.location("search").should("eq", `?path=${pathOf(pages[1])}`);
    cy.getBySelector("StudioSidePanel").should("exist");
  });

  it("asks about unsaved edits before switching, and stays on Cancel", () => {
    cy.window().then((win) => {
      win.zestyStore.dispatch({
        type: "MARK_ITEM_DIRTY",
        itemZUID: pages[0].meta.ZUID,
      });
    });
    cy.get('[data-cy$="SaveBar"]').should("exist");

    pickTemplate(block);
    cy.getBySelector("PendingEditsModal").should("exist");
    cy.getBySelector("PendingEditsModalCancel").click();
    cy.getBySelector("PendingEditsModal").should("not.exist");
    cy.location("search").should("eq", `?path=${pathOf(pages[0])}`);
    cy.getBySelector("StudioTemplateSelectInput").should(
      "have.value",
      pageset.label
    );

    pickTemplate(block);
    cy.getBySelector("PendingEditsModalDiscard").click();
    cy.location("search").should("include", `block=${block.ZUID}`);
  });

  it("shows an empty state for a model with no items", () => {
    pickTemplate(emptyModel);

    cy.location("search").should("eq", `?model=${emptyModel.ZUID}`);
    cy.getBySelector("StudioNavigationEmpty").should("be.visible");
    cy.getBySelector("StudioTemplateSelectInput").should(
      "have.value",
      emptyModel.label
    );
    cy.getBySelector("StudioResourceSelectInput").should("be.disabled");
  });
});
