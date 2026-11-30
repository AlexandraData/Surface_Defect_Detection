"""POST /predict stores each analysis. The first two tests run the real detector (marker: model)."""
import pytest
from sqlalchemy import select

from backend.db import Analysis, Detection, SessionLocal
from helpers import EXAMPLE_IMAGE, count_rows, headers_for, new_client_id


def upload(client, headers=None, conf=0.05):
    return client.post(
        f"/predict?conf={conf}", files={"file": ("p.jpg", EXAMPLE_IMAGE.read_bytes(), "image/jpeg")}, headers=headers or {}
    )


@pytest.mark.model
def test_predict_saves_the_analysis_and_one_row_per_box(api_with_model):
    client_id = new_client_id()
    response = upload(api_with_model, headers_for(client_id))
    assert response.status_code == 200
    body = response.json()
    assert body["analysis_id"] and body["count"] > 0
    assert count_rows(Analysis, id=body["analysis_id"], client_id=client_id) == 1
    assert count_rows(Detection, analysis_id=body["analysis_id"]) == body["count"]


@pytest.mark.model
def test_predict_without_a_browser_id_stores_a_null_owner(api_with_model):
    body = upload(api_with_model, conf=0.25).json()
    with SessionLocal() as session:
        analysis = session.scalar(select(Analysis).where(Analysis.id == body["analysis_id"]))
    assert analysis.client_id is None and analysis.conf == 0.25


def test_predict_rejects_a_malformed_browser_id(api):
    assert upload(api, {"X-Client-Id": "nope"}).status_code == 400
