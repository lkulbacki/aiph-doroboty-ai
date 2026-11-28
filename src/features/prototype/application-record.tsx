import type { ReactNode, Ref } from "react";
import { BackLink } from "@/components/back-link";
import { ProcessTimeline } from "@/components/process-timeline";
import { RecordSheet } from "@/components/record-sheet";
import { CvAttachment } from "./cv-attachment";
import { MatchScore } from "./match-score";
import { stageLabels, type Application, type Stage } from "./model";
import { recordingUrl } from "./project-ai";

type RecordEvent = { stage: Stage; at: string; note?: string };
const dateFormat = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Role controllers authorize the record and project the history before rendering. */
export function ApplicationRecord({
  application,
  companyName,
  audience,
  history,
  statusRef,
  children,
  footer,
}: {
  application: Pick<
    Application,
    | "candidateId"
    | "candidateName"
    | "jobTitle"
    | "stage"
    | "answer"
    | "projectResponse"
    | "cv"
    | "score"
    | "summary"
  >;
  companyName: string;
  audience: "candidate" | "employer";
  history: RecordEvent[];
  statusRef?: Ref<HTMLSpanElement>;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const candidate = audience === "candidate";
  const title = candidate ? application.jobTitle : application.candidateName;
  const context = candidate ? application.candidateName : application.jobTitle;
  const submitted = history[0];
  const projectResponse = application.projectResponse;
  return (
    <article className="recruiting-record editaurus-record">
      <header className="recruiting-header">
        <nav aria-label="Ścieżka nawigacji" className="record-breadcrumb">
          <BackLink to={candidate ? "/app/aplikacje" : "/app/kandydaci"}>
            {candidate ? "Moje aplikacje" : "Kandydaci"}
          </BackLink>
          <span aria-hidden="true">/</span>
          <span aria-current="page" className={candidate ? undefined : "ph-no-capture"}>
            {title}
          </span>
        </nav>
        <h1 className={candidate ? undefined : "ph-no-capture"}>{title}</h1>
        <div className="record-meta">
          <span className="ph-no-capture">
            {context} · {companyName}
          </span>
          <span className="record-stage" tabIndex={-1} ref={statusRef}>
            {stageLabels[application.stage]}
          </span>
          <MatchScore score={application.score} />
          {submitted && (
            <span>
              Złożona:{" "}
              <time dateTime={submitted.at}>{dateFormat.format(new Date(submitted.at))}</time>
            </span>
          )}
        </div>
      </header>
      <div className="recruiting-layout">
        <RecordSheet
          label={candidate ? "Twoja wysłana aplikacja" : "Materiały kandydata"}
          sections={[
            {
              value: "answer",
              label: "Odpowiedź",
              content: (
                <>
                  <h3>Przesłana aplikacja</h3>
                  <p className="ph-no-capture">{application.answer}</p>
                  {projectResponse && (
                    <section
                      className="project-response-card mt-6 ph-no-capture"
                      aria-labelledby="record-project-title"
                    >
                      <h3 id="record-project-title">Odpowiedź projektowa</h3>
                      <p className="project-response-prompt">{projectResponse.question}</p>
                      {projectResponse.voice ? (
                        <>
                          <audio
                            aria-label="Nagranie odpowiedzi"
                            className="w-full"
                            controls
                            src={recordingUrl(projectResponse.voice)}
                          />
                          {!candidate && (
                            <div className="project-response-summary">
                              <h4>Podsumowanie AI</h4>
                              <p>{projectResponse.voice.summary}</p>
                            </div>
                          )}
                          <div>
                            <h4>Transkrypcja nagrania</h4>
                            <p>{projectResponse.voice.transcript}</p>
                          </div>
                        </>
                      ) : (
                        <p>
                          {projectResponse.answer ||
                            (candidate
                              ? "Brak odpowiedzi na to pytanie."
                              : "Kandydat nie odpowiedział na to pytanie")}
                        </p>
                      )}
                    </section>
                  )}
                </>
              ),
            },
            {
              value: "cv",
              label: "CV",
              content: (
                <>
                  <h3>CV z momentu aplikowania</h3>
                  <CvAttachment
                    candidateId={application.candidateId}
                    fallbackText={application.cv}
                    layout="row"
                    preview
                  />
                </>
              ),
            },
          ]}
          footer={footer}
        >
          {children}
        </RecordSheet>
        <aside className="recruiting-margin" aria-label="Historia i podsumowanie">
          <section aria-labelledby="process-heading">
            <h2 id="process-heading">Historia procesu</h2>
            <ProcessTimeline
              items={history.map((event, index) => ({
                id: `${index}-${event.at}`,
                title: stageLabels[event.stage],
                dateTime: event.at,
                content: event.note ? (
                  <span className="ph-no-capture">{event.note}</span>
                ) : undefined,
              }))}
            />
          </section>
          <section className="record-summary" aria-labelledby="summary-heading">
            <h2 id="summary-heading">Podsumowanie</h2>
            <p className="ph-no-capture">{application.summary}</p>
          </section>
        </aside>
      </div>
    </article>
  );
}
