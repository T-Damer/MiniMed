"""Build the Signum Health shortcut on macOS. Only workflow instructions go to Apple for signing."""

import plistlib
import subprocess
import tempfile
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

ROOT = Path(__file__).resolve().parents[1]
NAME = "Signum Health.shortcut"
actions: list[dict[str, object]] = []


def action(name: str, **params: object) -> str:
    uid = str(uuid5(NAMESPACE_URL, f"signum-health/v1/{len(actions)}/{name}")).upper()
    actions.append(
        {
            "WFWorkflowActionIdentifier": f"is.workflow.actions.{name}",
            "WFWorkflowActionParameters": {**params, "UUID": uid},
        }
    )
    return uid


def output(uid: str) -> dict[str, object]:
    return {"Type": "ActionOutput", "OutputUUID": uid}


def token(value: dict[str, object]) -> dict[str, object]:
    return {"Value": value, "WFSerializationType": "WFTextTokenAttachment"}


def text(prefix: str, separator: str, values: list[str]) -> str:
    string = prefix
    attachments = {}
    for uid in values:
        string += separator
        attachments[f"{{{len(string)}, 1}}"] = output(uid)
        string += "\ufffc"
    return action(
        "gettext",
        WFTextActionText={
            "WFSerializationType": "WFTextTokenString",
            "Value": {"string": string, "attachmentsByRange": attachments},
        },
    )


def timestamp(uid: str) -> str:
    return action(
        "format.date",
        WFInput=token(output(uid)),
        WFDateFormatStyle="Custom",
        WFDateFormat="yyyy-MM-dd'T'HH:mm:ssXXX",
    )


def samples(key: str, kind: str, unit: str = "") -> str:
    fixed = {"VariableOverrides": {}, "Removable": False, "Bounded": True}
    found = action(
        "filter.health.quantity",
        WFHKSampleFilteringGroupBy="",
        WFHKSampleFilteringFillMissing=False,
        **({"WFHKSampleFilteringUnit": unit} if unit else {}),
        WFContentItemFilter={
            "WFSerializationType": "WFContentPredicateTableTemplate",
            "Value": {
                "WFActionParameterFilterPrefix": 1,
                "WFContentPredicateBoundedDate": True,
                "WFActionParameterFilterTemplates": [
                    {**fixed, "Property": "Type", "Operator": 4, "Enumeration": kind},
                    {
                        **fixed,
                        "Property": "Start Date",
                        "Number": 1,
                        "Unit": 16,
                        "Operator": 1001,
                    },
                ],
            },
        },
    )
    action(
        "repeat.each",
        WFControlFlowMode=0,
        GroupingIdentifier=found,
        WFInput=token(output(found)),
    )
    fields = []
    for field in ["Start Date", "End Date", "Value"]:
        value = action(
            "properties.health.quantity",
            WFContentItemPropertyName=field,
            WFInput=token({"Type": "Variable", "VariableName": "Repeat Item"}),
        )
        fields.append(value if field == "Value" else timestamp(value))
    text(key, "|", fields)
    rows = action("repeat.each", WFControlFlowMode=2, GroupingIdentifier=found)
    return action(
        "text.combine", WFInput=token(output(rows)), WFTextSeparator="New Lines"
    )


def build() -> None:
    rows = [
        samples("steps", "Steps", "count"),
        samples("rest", "Resting Heart Rate", "count/min"),
        samples("sleep", "Sleep"),
    ]
    now = action("date", WFDateActionMode="Current Date")
    payload = text("SIGNUM_HEALTH_V1", "\n", [timestamp(now), *rows])
    action("setclipboard", WFInput=token(output(payload)), WFLocalOnly=True)
    action(
        "alert",
        WFAlertActionTitle="Signum",
        WFAlertActionCancelButtonShown=False,
        WFAlertActionMessage="Вернитесь в Signum и нажмите «Вставить». После сохранения замените содержимое буфера обмена.",
    )
    workflow = {
        "WFWorkflowActions": actions,
        "WFWorkflowTypes": [],
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowClientVersion": "2600",
        "WFWorkflowIcon": {
            "WFWorkflowIconGlyphNumber": 59452,
            "WFWorkflowIconStartColor": 4282601983,
        },
        "WFWorkflowInputContentItemClasses": [],
    }
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / NAME
        source.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY))
        signed = Path(tmp) / "signed" / NAME
        signed.parent.mkdir()
        subprocess.run(
            [
                "/usr/bin/shortcuts",
                "sign",
                "--mode",
                "anyone",
                "--input",
                str(source),
                "--output",
                str(signed),
            ],
            check=True,
        )
        signed.chmod(0o644)
        signed.replace(ROOT / "apps/app/public/diary" / NAME)


if __name__ == "__main__":
    build()
